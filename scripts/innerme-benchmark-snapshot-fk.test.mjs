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
  assert.match(migration, /\\bdo \\$\\$[\\s\\S]*?end;\\s*\\$\\$;/i);
});

test("the snapshot migration replaces the nullable-on-delete baseline FK with RESTRICT", () => {
  assert.match(
    schema,
    /baseline_run_id uuid references public\.innerme_evaluation_runs\(id\) on delete restrict/i,
    "the canonical schema must express immutable baseline retention explicitly",
  );
  assert.doesNotMatch(
    schema,
    /baseline_run_id uuid references public\.innerme_evaluation_runs\(id\) on delete set null/i,
    "fresh schema creation must not reintroduce the old SET NULL conflict",
  );
  assert.match(
    migration,
    /from pg_catalog\.pg_constraint as constraint_row[\s\S]*?column_row\.attname = 'baseline_run_id'[\s\S]*?drop constraint %I/i,
    "the migration must locate and remove the existing FK by column, not assume its generated name",
  );
  assert.match(
    migration,
    /add constraint innerme_evaluation_runs_baseline_run_id_fkey\s+foreign key \(baseline_run_id\)\s+references public\.innerme_evaluation_runs\(id\)\s+on delete restrict/i,
    "a pinned baseline must not be deleted while another run references it",
  );
  assert.doesNotMatch(migration, /baseline_run_id[^;]*on delete set null/i);
});

test("the immutable-run trigger protects the pin and manifest fields on updates", () => {
  assert.match(migration, /new\.case_manifest is distinct from old\.case_manifest/i);
  assert.match(migration, /new\.case_manifest_hash is distinct from old\.case_manifest_hash/i);
  assert.match(migration, /new\.baseline_run_id is distinct from old\.baseline_run_id/i);
  assert.match(migration, /before update on public\.innerme_evaluation_runs/i);
});

test("the migration leaves result-row cascade and case-row restriction relationships unchanged", () => {
  assert.match(
    schema,
    /run_id uuid not null references public\.innerme_evaluation_runs\(id\) on delete cascade/i,
    "deleting an unreferenced run continues to cascade to its own result rows",
  );
  assert.match(
    schema,
    /case_id uuid not null references public\.innerme_evaluation_cases\(id\) on delete restrict/i,
    "a case used by historical results cannot be deleted",
  );
  assert.doesNotMatch(migration, /innerme_evaluation_results/i);
  assert.doesNotMatch(migration, /innerme_evaluation_cases/i);
});


test("authenticated administrators cannot delete run history through the table API", () => {
  assert.match(
    schema,
    /grant select, insert, update on public\.innerme_evaluation_runs to authenticated/i,
    "authenticated run access should remain select/insert/update only",
  );
  assert.doesNotMatch(
    schema,
    /grant\s+[^;]*delete[^;]*on public\.innerme_evaluation_runs to authenticated/i,
    "authenticated users must not receive direct run-delete privileges",
  );
  assert.doesNotMatch(
    schema,
    /create policy[^;]*innerme_evaluation_runs[^;]*for delete to authenticated/i,
    "there must be no authenticated RLS delete policy for evaluation runs",
  );
});
