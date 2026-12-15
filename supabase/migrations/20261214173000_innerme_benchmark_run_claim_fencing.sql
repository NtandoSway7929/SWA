-- InnerMe benchmark execution claims and fencing.
-- The 450-second lease exceeds Supabase's currently documented 400-second
-- maximum worker wall-clock duration by 50 seconds. Claims are renewed before
-- each case. A terminated worker cannot keep writing after expiry or takeover.

alter table public.innerme_evaluation_runs
  add column if not exists execution_claim_token uuid,
  add column if not exists execution_claimed_by uuid references auth.users(id) on delete restrict,
  add column if not exists execution_claimed_at timestamptz,
  add column if not exists execution_claim_expires_at timestamptz;

alter table public.innerme_evaluation_runs
  drop constraint if exists innerme_evaluation_runs_execution_claim_shape_check;
alter table public.innerme_evaluation_runs
  add constraint innerme_evaluation_runs_execution_claim_shape_check
  check (
    (
      execution_claim_token is null
      and execution_claimed_by is null
      and execution_claimed_at is null
      and execution_claim_expires_at is null
    )
    or (
      execution_claim_token is not null
      and execution_claimed_by is not null
      and execution_claimed_at is not null
      and execution_claim_expires_at is not null
    )
  );

alter table public.innerme_evaluation_results
  add column if not exists execution_claim_token uuid;

-- The authenticated runtime may update run summaries, but claim ownership is
-- writable only through the SECURITY DEFINER claim RPCs.
revoke update on table public.innerme_evaluation_runs from authenticated;
-- New runs may be inserted by the authenticated runtime, but the fencing
-- columns are intentionally omitted from its column-level INSERT grant.
revoke insert on table public.innerme_evaluation_runs from authenticated;
grant insert (
  trigger,
  created_by,
  provider_model,
  total_cases,
  benchmark_version,
  knowledge_snapshot_hash,
  case_manifest,
  case_manifest_hash,
  baseline_run_id,
  regression_status,
  status
) on table public.innerme_evaluation_runs to authenticated;

-- Fencing tokens are bearer capabilities for the active worker. The Edge
-- Function retains them in memory; authenticated REST clients must not be able
-- to read them from either the run or result tables.
revoke select on table public.innerme_evaluation_runs from authenticated;
grant select (
  id,
  trigger,
  provider_model,
  total_cases,
  passed_cases,
  failed_cases,
  pass_rate,
  average_score,
  started_at,
  completed_at,
  status,
  created_by,
  summary,
  benchmark_version,
  knowledge_snapshot_hash,
  baseline_run_id,
  delta_average_score,
  delta_pass_rate,
  regression_status,
  critical_failures,
  regression_summary,
  case_manifest,
  case_manifest_hash
) on table public.innerme_evaluation_runs to authenticated;

revoke select on table public.innerme_evaluation_results from authenticated;
grant select (
  id,
  run_id,
  case_id,
  prompt,
  answer,
  retrieval_matches,
  attributed_knowledge,
  dimension_scores,
  score,
  passed,
  judge_rationale,
  provider_model,
  created_at,
  case_key,
  severity,
  failure_flags,
  regressed_from_previous,
  execution_error_at
) on table public.innerme_evaluation_results to authenticated;
grant update (
  total_cases,
  passed_cases,
  failed_cases,
  pass_rate,
  average_score,
  provider_model,
  status,
  completed_at,
  regression_status,
  delta_average_score,
  delta_pass_rate,
  critical_failures,
  regression_summary,
  summary
) on table public.innerme_evaluation_runs to authenticated;

create index if not exists innerme_eval_runs_active_claim_idx
  on public.innerme_evaluation_runs (created_by, execution_claim_expires_at)
  where execution_claim_token is not null;

-- Claiming is a single conditional UPDATE. Concurrent requests for the same
-- run serialize on its row; only one token can own a live claim.
create or replace function public.innerme_claim_benchmark_run(
  p_run_id uuid,
  p_claim_token uuid,
  p_discard_if_conflict boolean default false
)
returns table (
  claimed boolean,
  lease_expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_rows integer := 0;
  v_benchmark_version integer;
  v_provider_model text;
  v_other_lease_expires_at timestamptz;
begin
  if v_user_id is null or not public.is_swayphics_admin() then
    raise exception 'InnerMe benchmark administrator access is required'
      using errcode = '42501';
  end if;

  if p_run_id is null or p_claim_token is null then
    raise exception 'A benchmark run ID and claim token are required'
      using errcode = '22023';
  end if;

  select run_row.benchmark_version, run_row.provider_model
    into v_benchmark_version, v_provider_model
  from public.innerme_evaluation_runs as run_row
  where run_row.id = p_run_id
    and run_row.created_by = v_user_id
    and run_row.status in ('running', 'inconclusive');

  if not found then
    return query select false, null::timestamptz;
    return;
  end if;

  -- Serialize claims for this admin and benchmark protocol so two simultaneous
  -- new-run requests cannot both start provider work under different run IDs.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      v_user_id::text || ':' || v_benchmark_version::text || ':' || v_provider_model,
      0
    )
  );

  select max(run_row.execution_claim_expires_at)
    into v_other_lease_expires_at
  from public.innerme_evaluation_runs as run_row
  where run_row.created_by = v_user_id
    and run_row.benchmark_version = v_benchmark_version
    and run_row.provider_model = v_provider_model
    and run_row.status in ('running', 'inconclusive')
    and run_row.id <> p_run_id
    and run_row.execution_claim_token is not null
    and run_row.execution_claim_expires_at > pg_catalog.clock_timestamp();

  if v_other_lease_expires_at is not null then
    if coalesce(p_discard_if_conflict, false) then
      delete from public.innerme_evaluation_runs as candidate
      where candidate.id = p_run_id
        and candidate.created_by = v_user_id
        and candidate.execution_claim_token is null
        and not exists (
          select 1
          from public.innerme_evaluation_results as result_row
          where result_row.run_id = candidate.id
        )
        and not exists (
          select 1
          from public.innerme_evaluation_runs as dependent_run
          where dependent_run.baseline_run_id = candidate.id
        );
    end if;

    return query select false, v_other_lease_expires_at;
    return;
  end if;

  return query
  update public.innerme_evaluation_runs as run_row
  set
    execution_claim_token = p_claim_token,
    execution_claimed_by = v_user_id,
    execution_claimed_at = pg_catalog.clock_timestamp(),
    execution_claim_expires_at = pg_catalog.clock_timestamp() + interval '450 seconds'
  where run_row.id = p_run_id
    and run_row.created_by = v_user_id
    and run_row.status in ('running', 'inconclusive')
    and (
      run_row.execution_claim_token is null
      or run_row.execution_claim_expires_at <= pg_catalog.clock_timestamp()
    )
  returning true, run_row.execution_claim_expires_at;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return query
    select false, run_row.execution_claim_expires_at
    from public.innerme_evaluation_runs as run_row
    where run_row.id = p_run_id
      and run_row.created_by = v_user_id;
  end if;
end;
$$;

create or replace function public.innerme_renew_benchmark_run_claim(
  p_run_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_rows integer := 0;
begin
  if v_user_id is null or not public.is_swayphics_admin() then
    raise exception 'InnerMe benchmark administrator access is required'
      using errcode = '42501';
  end if;

  update public.innerme_evaluation_runs as run_row
  set execution_claim_expires_at = pg_catalog.clock_timestamp() + interval '450 seconds'
  where run_row.id = p_run_id
    and run_row.created_by = v_user_id
    and run_row.execution_claim_token = p_claim_token
    and run_row.execution_claim_expires_at > pg_catalog.clock_timestamp()
    and run_row.status in ('running', 'inconclusive');

  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.innerme_release_benchmark_run_claim(
  p_run_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_rows integer := 0;
begin
  if v_user_id is null or not public.is_swayphics_admin() then
    raise exception 'InnerMe benchmark administrator access is required'
      using errcode = '42501';
  end if;

  update public.innerme_evaluation_runs as run_row
  set
    execution_claim_token = null,
    execution_claimed_by = null,
    execution_claimed_at = null,
    execution_claim_expires_at = null
  where run_row.id = p_run_id
    and run_row.created_by = v_user_id
    and run_row.execution_claim_token = p_claim_token;

  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Run summaries may be changed only by the current, unexpired owner of a claim.
-- Claim acquire/renew/release operations modify only claim metadata and remain
-- possible without changing the run's summary or lifecycle state.
create or replace function public.innerme_guard_benchmark_run_claim_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_run_payload_changed boolean := false;
  v_claim_metadata_changed boolean := false;
  v_claim_rpc_owner name;
begin
  if tg_op = 'INSERT' then
    v_claim_metadata_changed :=
      new.execution_claim_token is not null
      or new.execution_claimed_by is not null
      or new.execution_claimed_at is not null
      or new.execution_claim_expires_at is not null;
  else
    v_claim_metadata_changed :=
      new.execution_claim_token is distinct from old.execution_claim_token
      or new.execution_claimed_by is distinct from old.execution_claimed_by
      or new.execution_claimed_at is distinct from old.execution_claimed_at
      or new.execution_claim_expires_at is distinct from old.execution_claim_expires_at;
  end if;

  -- The service_role retains broad table privileges in the base schema. Do not
  -- let it manufacture or replace fencing tokens with a direct INSERT/UPDATE.
  -- The SECURITY DEFINER claim RPCs execute this trigger as their common owner.
  if v_claim_metadata_changed then
    select pg_catalog.pg_get_userbyid(claim_rpc.proowner)
      into v_claim_rpc_owner
    from pg_catalog.pg_proc as claim_rpc
    where claim_rpc.oid = 'public.innerme_claim_benchmark_run(uuid, uuid, boolean)'::regprocedure;

    if v_claim_rpc_owner is null or current_user is distinct from v_claim_rpc_owner then
      raise exception 'InnerMe benchmark claim metadata may only be changed through the claim RPCs';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    v_run_payload_changed :=
      (
        pg_catalog.to_jsonb(new)
        - array[
            'execution_claim_token',
            'execution_claimed_by',
            'execution_claimed_at',
            'execution_claim_expires_at'
          ]::text[]
      )
      is distinct from
      (
        pg_catalog.to_jsonb(old)
        - array[
            'execution_claim_token',
            'execution_claimed_by',
            'execution_claimed_at',
            'execution_claim_expires_at'
          ]::text[]
      );

    if v_run_payload_changed then
      if old.execution_claim_token is null
        or old.execution_claimed_by is distinct from auth.uid()
        or new.execution_claim_token is distinct from old.execution_claim_token
        or old.execution_claim_expires_at is null
        or old.execution_claim_expires_at <= pg_catalog.clock_timestamp()
      then
        raise exception 'InnerMe benchmark run claim is missing or stale; summary update rejected';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.innerme_claim_benchmark_run(uuid, uuid, boolean) from public, anon, service_role;
revoke all on function public.innerme_renew_benchmark_run_claim(uuid, uuid) from public, anon, service_role;
revoke all on function public.innerme_release_benchmark_run_claim(uuid, uuid) from public, anon, service_role;
grant execute on function public.innerme_claim_benchmark_run(uuid, uuid, boolean) to authenticated;
grant execute on function public.innerme_renew_benchmark_run_claim(uuid, uuid) to authenticated;
grant execute on function public.innerme_release_benchmark_run_claim(uuid, uuid) to authenticated;

drop trigger if exists innerme_evaluation_runs_claim_fence
  on public.innerme_evaluation_runs;
create trigger innerme_evaluation_runs_claim_fence
before insert or update on public.innerme_evaluation_runs
for each row execute function public.innerme_guard_benchmark_run_claim_update();

-- Every new or updated result must carry the active run claim token. DELETE of
-- retryable errors remains available when no live claim exists; during active
-- execution it is fenced to the same token. Cascading run deletion is allowed
-- after the parent row has disappeared.
create or replace function public.innerme_guard_benchmark_result_claim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_row_token uuid;
  v_active_token uuid;
  v_active_claimed_by uuid;
  v_user_id uuid := auth.uid();
  v_expires_at timestamptz;
begin
  if tg_op = 'DELETE' then
    v_run_id := old.run_id;
    v_row_token := old.execution_claim_token;
  else
    v_run_id := new.run_id;
    v_row_token := new.execution_claim_token;
  end if;

  select
    run_row.execution_claim_token,
    run_row.execution_claimed_by,
    run_row.execution_claim_expires_at
    into v_active_token, v_active_claimed_by, v_expires_at
  from public.innerme_evaluation_runs as run_row
  where run_row.id = v_run_id;

  if not found then
    if tg_op = 'DELETE' then
      return old;
    end if;
    raise exception 'InnerMe benchmark run does not exist; result write rejected';
  end if;

  if tg_op = 'DELETE' then
    if v_active_token is not null
      and v_expires_at > pg_catalog.clock_timestamp()
      and (
        v_row_token is distinct from v_active_token
        or v_active_claimed_by is distinct from v_user_id
      )
    then
      raise exception 'InnerMe benchmark run is actively claimed; result deletion rejected';
    end if;
    return old;
  end if;

  if v_active_token is null
    or v_expires_at is null
    or v_expires_at <= pg_catalog.clock_timestamp()
    or v_row_token is distinct from v_active_token
    or v_active_claimed_by is distinct from v_user_id
  then
    raise exception 'InnerMe benchmark claim is stale; result write rejected';
  end if;

  return new;
end;
$$;

revoke all on function public.innerme_guard_benchmark_run_claim_update() from public, anon, authenticated, service_role;
revoke all on function public.innerme_guard_benchmark_result_claim() from public, anon, authenticated, service_role;
drop trigger if exists innerme_evaluation_results_claim_fence
  on public.innerme_evaluation_results;
create trigger innerme_evaluation_results_claim_fence
before insert or update or delete on public.innerme_evaluation_results
for each row execute function public.innerme_guard_benchmark_result_claim();

comment on column public.innerme_evaluation_runs.execution_claim_token is
  'Fencing token for the current benchmark execution owner; replaced on lease takeover.';
comment on column public.innerme_evaluation_runs.execution_claim_expires_at is
  'Benchmark execution claim expiry; 450 seconds, above the currently documented 400-second maximum worker lifetime.';
comment on column public.innerme_evaluation_results.execution_claim_token is
  'Fencing token of the worker that wrote this benchmark result.';
