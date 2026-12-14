-- InnerMe benchmark run snapshot integrity.
-- New runs may store an immutable case manifest; legacy rows remain NULL and
-- are intentionally not backfilled from today's mutable case catalogue.

alter table public.innerme_evaluation_runs
  add column if not exists case_manifest jsonb,
  add column if not exists case_manifest_hash text;

alter table public.innerme_evaluation_runs
  drop constraint if exists innerme_evaluation_runs_case_manifest_shape_check;
alter table public.innerme_evaluation_runs
  add constraint innerme_evaluation_runs_case_manifest_shape_check
  check (
    case_manifest is null
    or (
      jsonb_typeof(case_manifest) = 'array'
      and jsonb_array_length(case_manifest) between 1 and 30
    )
  );

alter table public.innerme_evaluation_runs
  drop constraint if exists innerme_evaluation_runs_case_manifest_hash_check;
alter table public.innerme_evaluation_runs
  add constraint innerme_evaluation_runs_case_manifest_hash_check
  check (
    (case_manifest is null and case_manifest_hash is null)
    or (
      case_manifest is not null
      and case_manifest_hash is not null
      and case_manifest_hash ~ '^[0-9a-f]{64}$'
    )
  );

-- A pinned baseline is part of the immutable run history. The original
-- schema used ON DELETE SET NULL, which would attempt an UPDATE that the
-- immutability trigger correctly rejects. Express the intended retention rule
-- directly: a baseline cannot be deleted while any run still references it.
-- Discover the FK by its column rather than relying on PostgreSQL's generated
-- constraint name, so installations with a renamed constraint are handled too.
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
  add constraint innerme_evaluation_runs_baseline_run_id_fkey
  foreign key (baseline_run_id)
  references public.innerme_evaluation_runs(id)
  on delete restrict;

create or replace function public.innerme_guard_benchmark_run_snapshot()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.case_manifest is distinct from old.case_manifest
      or new.case_manifest_hash is distinct from old.case_manifest_hash
      or new.baseline_run_id is distinct from old.baseline_run_id
    then
      raise exception 'InnerMe benchmark run snapshot fields are immutable';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.innerme_guard_benchmark_run_snapshot() from public, anon, authenticated;
grant execute on function public.innerme_guard_benchmark_run_snapshot() to service_role;

drop trigger if exists innerme_evaluation_runs_snapshot_immutable
  on public.innerme_evaluation_runs;
create trigger innerme_evaluation_runs_snapshot_immutable
before update on public.innerme_evaluation_runs
for each row execute function public.innerme_guard_benchmark_run_snapshot();

comment on column public.innerme_evaluation_runs.case_manifest is
  'Immutable per-run snapshot of benchmark case definitions; NULL on legacy runs.';
comment on column public.innerme_evaluation_runs.case_manifest_hash is
  'Lowercase SHA-256 of canonical case_manifest JSON; NULL on legacy runs.';
comment on column public.innerme_evaluation_runs.baseline_run_id is
  'Immutable baseline run selected at creation; never replace during resume. Deletion is restricted while referenced by another run.';
