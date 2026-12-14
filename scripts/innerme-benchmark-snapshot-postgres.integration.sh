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
case "$server_version" in
  16.*) echo "Connected to disposable PostgreSQL server $server_version." ;;
  *)
    echo "Expected PostgreSQL 16 for the disposable migration test; received $server_version." >&2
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
  create role service_role nologin;
exception when duplicate_object then null;
end;
$$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid()
);

create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
as $$
  select false;
$$;
SQL

echo "Applying the canonical benchmark schema."
"${PSQL[@]}" --file supabase/innerme-evaluation.sql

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

echo "Testing migrated foreign-key, immutable-trigger, and delete semantics."
"${PSQL[@]}" <<'SQL'
do $$
declare
  v_delete_action "char";
  v_case_id uuid := gen_random_uuid();
  v_baseline_id uuid;
  v_dependent_id uuid;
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
    provider_model,
    total_cases,
    benchmark_version,
    status,
    case_manifest,
    case_manifest_hash
  ) values (
    'postgres-integration-test',
    1,
    1,
    'completed',
    v_case_manifest,
    v_manifest_hash
  )
  returning id into v_baseline_id;

  insert into public.innerme_evaluation_runs (
    provider_model,
    total_cases,
    benchmark_version,
    status,
    case_manifest,
    case_manifest_hash,
    baseline_run_id
  ) values (
    'postgres-integration-test',
    1,
    1,
    'running',
    v_case_manifest,
    v_manifest_hash,
    v_baseline_id
  )
  returning id into v_dependent_id;

  insert into public.innerme_evaluation_results (
    run_id, case_id, prompt, score, passed
  ) values (
    v_dependent_id, v_case_id, 'Use supplied evidence.', 90, true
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

echo "PostgreSQL snapshot migration integration test passed."
