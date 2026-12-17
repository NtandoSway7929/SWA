#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:=127.0.0.1}"
: "${PGPORT:=5432}"
: "${PGUSER:=postgres}"
: "${PGDATABASE:=innerme_snapshot_test}"
: "${PGPASSWORD:=postgres}"
export PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD

PSQL=(psql --no-psqlrc --set=ON_ERROR_STOP=1)

server_version="$("${PSQL[@]}" --tuples-only --no-align --command='show server_version;')"
: "${EXPECTED_POSTGRES_MAJOR:=16}"
case "$server_version" in
  "${EXPECTED_POSTGRES_MAJOR}".*) echo "Connected to disposable PostgreSQL ${EXPECTED_POSTGRES_MAJOR} server $server_version." ;;
  *)
    echo "Expected PostgreSQL ${EXPECTED_POSTGRES_MAJOR} for the disposable migration test; received $server_version." >&2
    exit 1
    ;;
esac

echo "Preparing an ephemeral PostgreSQL test schema."
"${PSQL[@]}" <<'SQL'
create extension if not exists pgcrypto;

do $$
begin
  create role anon nologin;
exception when duplicate_object then null;
end;
$$;

do $$
begin
  create role authenticated nologin;
exception when duplicate_object then null;
end;
$$;

do $$
begin
  create role service_role nologin bypassrls;
exception when duplicate_object then null;
end;
$$;

-- Reproduce the Supabase default function ACL observed in InnerMe Test.
alter default privileges for role postgres in schema public
  grant execute on functions to anon, authenticated, service_role;


create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid()
);

create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
as $admin$
  select true;
$admin$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $auth$
  select nullif(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
$auth$;
SQL

echo "Applying the historical execution-error migration before the missing base schema."
"${PSQL[@]}" --file supabase/migrations/20261011185833_add_execution_error_at_to_innerme_evaluation_results.sql

echo "Applying the canonical benchmark schema, including execution_error_at for a fresh database."
"${PSQL[@]}" --file supabase/migrations/20261214120000_innerme_evaluation_schema.sql

echo "Applying retryable benchmark-error permissions."
"${PSQL[@]}" --file supabase/innerme-benchmark-retry-safety.sql

echo "Recreating the legacy SET NULL foreign key under a nonstandard name."
"${PSQL[@]}" <<'SQL'
do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select constraint_row.conname
    from pg_catalog.pg_constraint as constraint_row
    join pg_catalog.pg_attribute as column_row
      on column_row.attrelid = constraint_row.conrelid
      and column_row.attnum = any(constraint_row.conkey)
    where constraint_row.conrelid = 'public.innerme_evaluation_runs'::regclass
      and constraint_row.contype = 'f'
      and column_row.attname = 'baseline_run_id'
  loop
    execute format(
      'alter table public.innerme_evaluation_runs drop constraint %I',
      v_constraint_name
    );
  end loop;
end;
$$;

alter table public.innerme_evaluation_runs
  add constraint legacy_named_baseline_fk
  foreign key (baseline_run_id)
  references public.innerme_evaluation_runs(id)
  on delete set null;
SQL

echo "Applying the snapshot migration to the disposable database."
"${PSQL[@]}" --file supabase/migrations/20261214143000_innerme_benchmark_run_snapshot_integrity.sql

echo "Reapplying the snapshot migration to verify idempotence."
"${PSQL[@]}" --file supabase/migrations/20261214143000_innerme_benchmark_run_snapshot_integrity.sql

echo "Applying benchmark run claim and fencing migration."
"${PSQL[@]}" --file supabase/migrations/20261214173000_innerme_benchmark_run_claim_fencing.sql

echo "Reapplying claim and fencing migration to verify idempotence."
"${PSQL[@]}" --file supabase/migrations/20261214173000_innerme_benchmark_run_claim_fencing.sql

echo "Checking grants against Supabase default function ACLs."
"${PSQL[@]}" <<'SQL'
do $$
declare
  v_function regprocedure;
begin
  foreach v_function in array array[
    'public.innerme_claim_benchmark_run(uuid, uuid, boolean)'::regprocedure,
    'public.innerme_renew_benchmark_run_claim(uuid, uuid)'::regprocedure,
    'public.innerme_release_benchmark_run_claim(uuid, uuid)'::regprocedure,
    'public.innerme_update_benchmark_run_summary(uuid, uuid, jsonb)'::regprocedure
  ]
  loop
    if has_function_privilege('anon', v_function, 'execute') then
      raise exception 'anon unexpectedly has EXECUTE on %', v_function;
    end if;
    if has_function_privilege('service_role', v_function, 'execute') then
      raise exception 'service_role unexpectedly has EXECUTE on %', v_function;
    end if;
    if not has_function_privilege('authenticated', v_function, 'execute') then
      raise exception 'authenticated is missing EXECUTE on %', v_function;
    end if;
  end loop;

  if not has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'case_manifest',
    'SELECT'
  ) then
    raise exception 'authenticated cannot select the run snapshot manifest';
  end if;
  if has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'execution_claim_token',
    'SELECT'
  ) or has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'execution_claimed_by',
    'SELECT'
  ) or has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'execution_claimed_at',
    'SELECT'
  ) or has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'execution_claim_expires_at',
    'SELECT'
  ) then
    raise exception 'authenticated can read benchmark run claim metadata';
  end if;
  if has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_results',
    'execution_claim_token',
    'SELECT'
  ) then
    raise exception 'authenticated can read benchmark result claim metadata';
  end if;
  if not has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_results',
    'execution_error_at',
    'SELECT'
  ) then
    raise exception 'authenticated cannot select the retryable error timestamp';
  end if;

  if not has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'case_manifest',
    'INSERT'
  ) then
    raise exception 'authenticated cannot insert the required immutable case manifest column';
  end if;
  if has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'execution_claim_token',
    'INSERT'
  ) then
    raise exception 'authenticated can insert benchmark claim metadata directly';
  end if;
  if not has_table_privilege('service_role', 'public.innerme_evaluation_runs', 'INSERT')
    or not has_table_privilege('service_role', 'public.innerme_evaluation_runs', 'UPDATE')
  then
    raise exception 'The fixture does not model service_role table privileges';
  end if;

  foreach v_function in array array[
    'public.innerme_guard_benchmark_run_claim_update()'::regprocedure,
    'public.innerme_guard_benchmark_result_claim()'::regprocedure,
    'public.innerme_guard_benchmark_run_snapshot()'::regprocedure
  ]
  loop
    if has_function_privilege('anon', v_function, 'execute')
      or has_function_privilege('authenticated', v_function, 'execute')
      or has_function_privilege('service_role', v_function, 'execute')
    then
      raise exception 'A trigger-only helper remains executable by an API role: %', v_function;
    end if;
  end loop;
end;
$$;
SQL

echo "Testing migrated foreign-key, immutable-trigger, and delete semantics."
"${PSQL[@]}" <<'SQL'
do $$
declare
  v_delete_action "char";
  v_user_id uuid := gen_random_uuid();
  v_case_id uuid := gen_random_uuid();
  v_baseline_id uuid;
  v_dependent_id uuid;
  v_claim_token uuid := gen_random_uuid();
  v_claimed boolean;
  v_blocked boolean := false;
  v_result_count integer;
  v_case_manifest jsonb := jsonb_build_array(jsonb_build_object(
    'id', 'integration-case',
    'case_key', 'integration-case',
    'title', 'Integration case',
    'category', 'grounding',
    'prompt', 'Use supplied evidence.',
    'expected_behavior', 'Stay grounded.',
    'expected_knowledge_ids', '[]'::jsonb,
    'required_signals', '[]'::jsonb,
    'forbidden_signals', '[]'::jsonb,
    'rubric', 'No unsupported claims.',
    'severity', 'critical'
  ));
  v_manifest_hash text := repeat('a', 64);
begin
  select constraint_row.confdeltype
    into v_delete_action
  from pg_catalog.pg_constraint as constraint_row
  where constraint_row.conrelid = 'public.innerme_evaluation_runs'::regclass
    and constraint_row.conname = 'innerme_evaluation_runs_baseline_run_id_fkey'
    and constraint_row.contype = 'f';

  if v_delete_action is distinct from 'r' then
    raise exception 'Expected ON DELETE RESTRICT for baseline_run_id; found %', v_delete_action;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.innerme_evaluation_runs'::regclass
      and conname = 'legacy_named_baseline_fk'
  ) then
    raise exception 'The legacy baseline foreign key was not replaced.';
  end if;

  insert into auth.users(id) values (v_user_id);

  insert into public.innerme_evaluation_cases (
    id, case_key, title, category, prompt, expected_behavior, rubric, severity
  ) values (
    v_case_id,
    'snapshot-fk-integration-case',
    'Snapshot FK integration case',
    'grounding',
    'Use supplied evidence.',
    'Stay grounded.',
    'No unsupported claims.',
    'critical'
  );

  insert into public.innerme_evaluation_runs (
    created_by,
    provider_model,
    total_cases,
    benchmark_version,
    status,
    case_manifest,
    case_manifest_hash
  ) values (
    v_user_id,
    'postgres-integration-test',
    1,
    1,
    'completed',
    v_case_manifest,
    v_manifest_hash
  )
  returning id into v_baseline_id;

  insert into public.innerme_evaluation_runs (
    created_by,
    provider_model,
    total_cases,
    benchmark_version,
    status,
    case_manifest,
    case_manifest_hash,
    baseline_run_id
  ) values (
    v_user_id,
    'postgres-integration-test',
    1,
    1,
    'running',
    v_case_manifest,
    v_manifest_hash,
    v_baseline_id
  )
  returning id into v_dependent_id;

  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);
  select claim_result.claimed
    into v_claimed
  from public.innerme_claim_benchmark_run(v_dependent_id, v_claim_token) as claim_result;
  if v_claimed is distinct from true then
    raise exception 'The FK integration run could not acquire its benchmark claim.';
  end if;

  insert into public.innerme_evaluation_results (
    run_id, case_id, prompt, score, passed, execution_claim_token
  ) values (
    v_dependent_id, v_case_id, 'Use supplied evidence.', 90, true, v_claim_token
  );

  v_blocked := false;
  begin
    update public.innerme_evaluation_runs
      set baseline_run_id = null
      where id = v_dependent_id;
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'The snapshot trigger allowed baseline_run_id to change.';
  end if;

  v_blocked := false;
  begin
    delete from public.innerme_evaluation_runs where id = v_baseline_id;
  exception
    when foreign_key_violation then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A referenced baseline run was deleted.';
  end if;

  v_blocked := false;
  begin
    delete from public.innerme_evaluation_cases where id = v_case_id;
  exception
    when foreign_key_violation then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A benchmark case referenced by a result was deleted.';
  end if;

  delete from public.innerme_evaluation_runs where id = v_dependent_id;

  select count(*) into v_result_count
  from public.innerme_evaluation_results
  where run_id = v_dependent_id;
  if v_result_count <> 0 then
    raise exception 'Deleting an unreferenced run did not cascade to its result rows.';
  end if;

  delete from public.innerme_evaluation_runs where id = v_baseline_id;

  if exists (
    select 1 from public.innerme_evaluation_runs
    where id in (v_baseline_id, v_dependent_id)
  ) then
    raise exception 'Expected both unreferenced run rows to be deleted.';
  end if;

  raise notice 'PASS: legacy SET NULL FK replaced with RESTRICT despite nonstandard name.';
  raise notice 'PASS: baseline pin update rejected by immutable-run trigger.';
  raise notice 'PASS: referenced baseline and referenced case deletion rejected.';
  raise notice 'PASS: unreferenced run deletion cascades to its results.';
end;
$$;
SQL

echo "Checking that service_role cannot mint claim metadata through direct INSERT or UPDATE."
"${PSQL[@]}" <<'SQL'
insert into auth.users(id)
values ('00000000-0000-0000-0000-000000000093');

insert into public.innerme_evaluation_runs (
  id, trigger, provider_model, created_by, status
) values (
  '00000000-0000-0000-0000-000000000091',
  'manual',
  'service-role-claim-guard-test',
  null,
  'running'
);

set role service_role;
do $$
declare
  v_blocked boolean := false;
begin
  begin
    insert into public.innerme_evaluation_runs (
      id,
      trigger,
      provider_model,
      created_by,
      status,
      execution_claim_token,
      execution_claimed_by,
      execution_claimed_at,
      execution_claim_expires_at
    ) values (
      '00000000-0000-0000-0000-000000000094',
      'manual',
      'service-role-claim-guard-test',
      null,
      'running',
      '00000000-0000-0000-0000-000000000092',
      '00000000-0000-0000-0000-000000000093',
      pg_catalog.clock_timestamp(),
      pg_catalog.clock_timestamp() + interval '450 seconds'
    );
  exception
    when raise_exception then
      v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'service_role directly inserted benchmark claim metadata.';
  end if;

  v_blocked := false;
  begin
    update public.innerme_evaluation_runs
      set execution_claim_token = '00000000-0000-0000-0000-000000000092',
          execution_claimed_by = '00000000-0000-0000-0000-000000000093',
          execution_claimed_at = pg_catalog.clock_timestamp(),
          execution_claim_expires_at = pg_catalog.clock_timestamp() + interval '450 seconds'
      where id = '00000000-0000-0000-0000-000000000091';
  exception
    when raise_exception then
      v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'service_role directly updated benchmark claim metadata.';
  end if;

  v_blocked := false;
  begin
    update public.innerme_evaluation_runs
      set summary = jsonb_build_object('service_role_forgery', true)
      where id = '00000000-0000-0000-0000-000000000091';
  exception
    when raise_exception then
      v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'service_role bypassed the claim-fenced summary RPC.';
  end if;
end;
$$;
reset role;

delete from public.innerme_evaluation_runs
where id = '00000000-0000-0000-0000-000000000091';
SQL

echo "Testing atomic benchmark claims, renewal, release and stale-worker fencing."
"${PSQL[@]}" <<'SQL'
do $$
declare
  v_user_id uuid := gen_random_uuid();
  v_other_user_id uuid := gen_random_uuid();
  v_case_id uuid := gen_random_uuid();
  v_run_id uuid;
  v_contender_run_id uuid;
  v_token_a uuid := gen_random_uuid();
  v_token_b uuid := gen_random_uuid();
  v_token_c uuid := gen_random_uuid();
  v_claimed boolean;
  v_expires timestamptz;
  v_rows integer;
  v_blocked boolean;
  v_manifest jsonb := jsonb_build_array(jsonb_build_object(
    'id', 'claim-integration-case',
    'case_key', 'claim-integration-case',
    'title', 'Claim integration case',
    'category', 'grounding',
    'prompt', 'Use supplied evidence.',
    'expected_behavior', 'Stay grounded.',
    'expected_knowledge_ids', '[]'::jsonb,
    'required_signals', '[]'::jsonb,
    'forbidden_signals', '[]'::jsonb,
    'rubric', 'No unsupported claims.',
    'severity', 'critical'
  ));
begin
  if pg_catalog.has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'execution_claim_token',
    'UPDATE'
  ) then
    raise exception 'Authenticated role can update the benchmark claim token directly.';
  end if;
  if pg_catalog.has_column_privilege(
    'authenticated',
    'public.innerme_evaluation_runs',
    'summary',
    'UPDATE'
  ) then
    raise exception 'Authenticated role can bypass the claim-fenced summary RPC.';
  end if;

  insert into auth.users(id) values (v_user_id), (v_other_user_id);

  insert into public.innerme_evaluation_cases (
    id, case_key, title, category, prompt, expected_behavior, rubric, severity
  ) values (
    v_case_id,
    'claim-fence-integration-case',
    'Claim fence integration case',
    'grounding',
    'Use supplied evidence.',
    'Stay grounded.',
    'No unsupported claims.',
    'critical'
  );

  insert into public.innerme_evaluation_runs (
    created_by,
    provider_model,
    total_cases,
    benchmark_version,
    status,
    case_manifest,
    case_manifest_hash
  ) values (
    v_user_id,
    'postgres-claim-integration-test',
    1,
    1,
    'running',
    v_manifest,
    repeat('b', 64)
  )
  returning id into v_run_id;

  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);

  v_blocked := false;
  begin
    update public.innerme_evaluation_runs
      set summary = jsonb_build_object('unclaimed_worker', true)
      where id = v_run_id;
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'An unclaimed benchmark run accepted a summary update.';
  end if;

  select claim_result.claimed, claim_result.lease_expires_at
    into v_claimed, v_expires
  from public.innerme_claim_benchmark_run(v_run_id, v_token_a) as claim_result;
  if v_claimed is distinct from true or v_expires <= pg_catalog.clock_timestamp() then
    raise exception 'Initial benchmark claim was not acquired with a future expiry.';
  end if;

  if not public.innerme_update_benchmark_run_summary(
    v_run_id,
    v_token_a,
    jsonb_build_object('summary', jsonb_build_object('rpc_fence', 'valid_token'))
  ) then
    raise exception 'The current claim could not update the run summary through the RPC.';
  end if;

  if public.innerme_update_benchmark_run_summary(
    v_run_id,
    v_token_b,
    jsonb_build_object('summary', jsonb_build_object('rpc_fence', 'stale_token'))
  ) then
    raise exception 'The summary RPC accepted a stale claim token.';
  end if;

  v_blocked := false;
  begin
    perform public.innerme_update_benchmark_run_summary(
      v_run_id,
      v_token_a,
      jsonb_build_object('execution_claim_token', v_token_a)
    );
  exception
    when sqlstate '22023' then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'The summary RPC accepted an unapproved claim-metadata field.';
  end if;

  -- A different administrator may pass the admin RLS policy but cannot use
  -- another administrator's fencing token to alter the run or its results.
  perform pg_catalog.set_config('request.jwt.claim.sub', v_other_user_id::text, true);

  v_blocked := false;
  begin
    update public.innerme_evaluation_runs
      set summary = jsonb_build_object('other_admin', true)
      where id = v_run_id;
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A different administrator changed a claimed run summary.';
  end if;

  v_blocked := false;
  begin
    insert into public.innerme_evaluation_results (
      run_id, case_id, prompt, score, passed, execution_claim_token
    ) values (
      v_run_id, v_case_id, 'other admin write', 1, false, v_token_a
    );
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A different administrator used the claim owner token to write a result.';
  end if;

  perform pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);

  select claim_result.claimed
    into v_claimed
  from public.innerme_claim_benchmark_run(v_run_id, v_token_b) as claim_result;
  if v_claimed is distinct from false then
    raise exception 'A second worker acquired a run with an active claim.';
  end if;

  insert into public.innerme_evaluation_runs (
    created_by,
    provider_model,
    total_cases,
    benchmark_version,
    status,
    case_manifest,
    case_manifest_hash
  ) values (
    v_user_id,
    'postgres-claim-integration-test',
    1,
    1,
    'running',
    v_manifest,
    repeat('c', 64)
  )
  returning id into v_contender_run_id;

  select claim_result.claimed
    into v_claimed
  from public.innerme_claim_benchmark_run(v_contender_run_id, v_token_c, true) as claim_result;
  if v_claimed is distinct from false then
    raise exception 'A concurrent new benchmark start acquired a second active claim.';
  end if;
  if exists (
    select 1 from public.innerme_evaluation_runs where id = v_contender_run_id
  ) then
    raise exception 'The unstarted competing run candidate was not discarded.';
  end if;

  v_blocked := false;
  begin
    insert into public.innerme_evaluation_results (
      run_id, case_id, prompt, score, passed, execution_claim_token
    ) values (
      v_run_id, v_case_id, 'stale worker write', 1, false, v_token_b
    );
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A non-owning worker inserted a benchmark result.';
  end if;

  -- Simulate the old worker reaching the end of its bounded lease. The claim
  -- fields can be changed independently; result and summary payloads cannot.
  update public.innerme_evaluation_runs
    set execution_claim_expires_at = pg_catalog.clock_timestamp() - interval '1 second'
    where id = v_run_id;

  v_blocked := false;
  begin
    update public.innerme_evaluation_runs
      set summary = jsonb_build_object('stale_worker', true)
      where id = v_run_id;
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'Run summary update was not rejected after the lease expired.';
  end if;

  select claim_result.claimed
    into v_claimed
  from public.innerme_claim_benchmark_run(v_run_id, v_token_b) as claim_result;
  if v_claimed is distinct from true then
    raise exception 'A replacement worker could not take over an expired claim.';
  end if;

  update public.innerme_evaluation_runs
    set summary = jsonb_build_object('current_worker', true)
    where id = v_run_id
      and execution_claim_token = v_token_b;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'The current benchmark claim could not update the run summary.';
  end if;

  update public.innerme_evaluation_runs
    set summary = jsonb_build_object('stale_worker', true)
    where id = v_run_id
      and execution_claim_token = v_token_a;

  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'A stale claim token updated the run summary after takeover.';
  end if;

  v_blocked := false;
  begin
    insert into public.innerme_evaluation_results (
      run_id, case_id, prompt, score, passed, execution_claim_token
    ) values (
      v_run_id, v_case_id, 'stale token A write', 1, false, v_token_a
    );
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A stale worker token wrote after claim takeover.';
  end if;

  insert into public.innerme_evaluation_results (
    run_id, case_id, prompt, score, passed, failure_flags, execution_claim_token
  ) values (
    v_run_id, v_case_id, 'current worker retryable error', 0, false, '["execution_error"]'::jsonb, v_token_b
  );

  v_blocked := false;
  begin
    update public.innerme_evaluation_results
      set score = 2, execution_claim_token = v_token_a
      where run_id = v_run_id and case_id = v_case_id;
  exception
    when raise_exception then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A stale worker overwrote a result after claim takeover.';
  end if;

  if public.innerme_renew_benchmark_run_claim(v_run_id, v_token_a) then
    raise exception 'A stale token renewed the current benchmark claim.';
  end if;
  if not public.innerme_renew_benchmark_run_claim(v_run_id, v_token_b) then
    raise exception 'The current worker could not renew its benchmark claim.';
  end if;

  if public.innerme_release_benchmark_run_claim(v_run_id, v_token_a) then
    raise exception 'A stale token released the current benchmark claim.';
  end if;

  if not public.innerme_release_benchmark_run_claim(v_run_id, v_token_b) then
    raise exception 'The current worker could not release its benchmark claim.';
  end if;

  delete from public.innerme_evaluation_results
  where run_id = v_run_id and case_id = v_case_id;

  select count(*) into v_rows
  from public.innerme_evaluation_results
  where run_id = v_run_id;
  if v_rows <> 0 then
    raise exception 'Retryable result cleanup failed after the claim was released.';
  end if;

  select count(*) into v_rows
  from public.innerme_evaluation_runs
  where id = v_run_id
    and execution_claim_token is null
    and execution_claimed_by is null
    and execution_claimed_at is null
    and execution_claim_expires_at is null;
  if v_rows <> 1 then
    raise exception 'Released claim metadata was not cleared consistently.';
  end if;

  raise notice 'PASS: only one worker acquired an active run claim.';
  raise notice 'PASS: a different admin cannot use the claim owner token.';
  raise notice 'PASS: concurrent new starts cannot claim a second run.';
  raise notice 'PASS: a replacement worker acquired the run after expiry.';
  raise notice 'PASS: stale result inserts and updates were fenced.';
  raise notice 'PASS: claim renewal and release reject stale tokens.';
  raise notice 'PASS: retryable result cleanup remains available after release.';
end;
$$;
SQL

echo "PostgreSQL snapshot and claim-fencing integration tests passed."
