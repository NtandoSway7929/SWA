import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/20261214143000_innerme_benchmark_run_snapshot_integrity.sql", import.meta.url),
  "utf8",
);
const schema = readFileSync(
  new URL("../supabase/innerme-evaluation.sql", import.meta.url),
  "utf8",
);

test("the migration's dynamic foreign-key discovery block is validly dollar-quoted", () => {
  assert.ok(migration.includes("do $$\ndeclare"));
  assert.ok(migration.includes("end;\n$$;"));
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
