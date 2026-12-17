import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/20261214143000_innerme_benchmark_run_snapshot_integrity.sql", import.meta.url),
  "utf8",
);
const schema = readFileSync(
  new URL("../supabase/migrations/20261214120000_innerme_evaluation_schema.sql", import.meta.url),
  "utf8",
);

const executionErrorMigration = readFileSync(
  new URL("../supabase/migrations/20261011185833_add_execution_error_at_to_innerme_evaluation_results.sql", import.meta.url),
  "utf8",
);
const integrationScript = readFileSync(
  new URL("./innerme-benchmark-snapshot-postgres.integration.sh", import.meta.url),
  "utf8",
);

test("the canonical benchmark schema includes the retryable execution-error timestamp", () => {
  assert.match(schema, /execution_error_at timestamptz/);
  assert.match(schema, /comment on column public\.innerme_evaluation_results\.execution_error_at is/i);
});

test("the historical timestamp migration safely precedes a missing benchmark base table", () => {
  assert.match(executionErrorMigration, /do \$innerme_execution_error_migration\$/i);
  assert.match(executionErrorMigration, /to_regclass\('public\.innerme_evaluation_results'\) is not null/i);
  assert.match(executionErrorMigration, /add column if not exists execution_error_at timestamptz/i);
  assert.match(executionErrorMigration, /end if;[\s\S]*end;[\s\S]*\$innerme_execution_error_migration\$/i);
  assert.ok(
    integrationScript.indexOf("20261011185833_add_execution_error_at_to_innerme_evaluation_results.sql") <
      integrationScript.indexOf("supabase/migrations/20261214120000_innerme_evaluation_schema.sql"),
    "the empty-database integration test must apply the legacy migration before the base schema",
  );
});

test("the migration's dynamic foreign-key discovery block is validly dollar-quoted", () => {
  const normalizedMigration = migration.replace(/\r\n?/g, "\n");
  assert.ok(normalizedMigration.includes("do $$\ndeclare"));
  assert.ok(normalizedMigration.includes("end;\n$$;"));
});

test("the baseline foreign key consistently restricts deletion while pinned", () => {
  assert.ok(schema.includes(
    "baseline_run_id uuid references public.innerme_evaluation_runs(id) on delete restrict",
  ));
  assert.ok(!schema.includes(
    "baseline_run_id uuid references public.innerme_evaluation_runs(id) on delete set null",
  ));

  assert.ok(migration.includes("from pg_catalog.pg_constraint as constraint_row"));
  assert.ok(migration.includes("column_row.attname = 'baseline_run_id'"));
  assert.ok(migration.includes(
    "'alter table public.innerme_evaluation_runs drop constraint %I'",
  ));
  assert.ok(migration.includes(
    "add constraint innerme_evaluation_runs_baseline_run_id_fkey",
  ));
  assert.ok(migration.includes("foreign key (baseline_run_id)"));
  assert.ok(migration.includes("references public.innerme_evaluation_runs(id)"));
  assert.ok(migration.includes("on delete restrict"));
  assert.ok(!migration.includes("on delete set null"));
});

test("the immutable-run trigger protects the pin and manifest fields on updates", () => {
  assert.ok(migration.includes(
    "new.case_manifest is distinct from old.case_manifest",
  ));
  assert.ok(migration.includes(
    "new.case_manifest_hash is distinct from old.case_manifest_hash",
  ));
  assert.ok(migration.includes(
    "new.baseline_run_id is distinct from old.baseline_run_id",
  ));
  assert.ok(migration.includes(
    "before update on public.innerme_evaluation_runs",
  ));
});

test("the migration leaves result-row cascade and case-row restriction relationships unchanged", () => {
  assert.ok(schema.includes(
    "run_id uuid not null references public.innerme_evaluation_runs(id) on delete cascade",
  ));
  assert.ok(schema.includes(
    "case_id uuid not null references public.innerme_evaluation_cases(id) on delete restrict",
  ));
  assert.ok(!migration.includes("innerme_evaluation_results"));
  assert.ok(!migration.includes("innerme_evaluation_cases"));
});

test("authenticated administrators cannot delete run history through the table API", () => {
  assert.ok(schema.includes(
    "grant select, insert, update on public.innerme_evaluation_runs to authenticated",
  ));
  assert.ok(!schema.includes(
    "grant select, insert, update, delete on public.innerme_evaluation_runs to authenticated",
  ));
  assert.ok(!schema.includes(
    "create policy \"innerme evaluation runs admins can delete\"",
  ));
});
