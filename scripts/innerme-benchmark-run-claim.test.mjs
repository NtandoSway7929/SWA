import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/20261214173000_innerme_benchmark_run_claim_fencing.sql", import.meta.url),
  "utf8",
);
const snapshotMigration = readFileSync(
  new URL("../supabase/migrations/20261214143000_innerme_benchmark_run_snapshot_integrity.sql", import.meta.url),
  "utf8",
);
const integrationScript = readFileSync(
  new URL("../scripts/innerme-benchmark-snapshot-postgres.integration.sh", import.meta.url),
  "utf8",
);
const runtime = readFileSync(
  new URL("../supabase/functions/swayphics-ai/index.ts", import.meta.url),
  "utf8",
);
const benchmarkStart = runtime.indexOf('if (body.action === "run_innerme_benchmark")');
assert.notEqual(benchmarkStart, -1, "benchmark action must remain present");
const benchmarkRuntime = runtime.slice(benchmarkStart);

test("benchmark claim lease exceeds the documented maximum worker lifetime", () => {
  assert.match(migration, /interval '450 seconds'/);
  assert.match(migration, /execution_claim_expires_at <= pg_catalog\.clock_timestamp\(\)/);
  assert.match(migration, /execution_claim_expires_at > pg_catalog\.clock_timestamp\(\)/);
});

test("the lease contains the documented 50-second wall-clock safety margin", () => {
  const leaseSeconds = Number(migration.match(/interval '(\d+) seconds'/)?.[1] || 0);
  const documentedMaxSeconds = 400;
  const safetyMarginSeconds = 50;
  assert.equal(leaseSeconds, documentedMaxSeconds + safetyMarginSeconds);
});

test("claim, renewal, release and summary RPCs are admin-scoped and authenticated-only", () => {
  assert.match(migration, /v_user_id uuid := auth\.uid\(\)/);
  assert.match(migration, /not public\.is_swayphics_admin\(\)/);
  assert.match(migration, /revoke all on function public\.innerme_claim_benchmark_run\(uuid, uuid, boolean\) from public, anon, service_role/i);
  assert.match(migration, /revoke all on function public\.innerme_renew_benchmark_run_claim\(uuid, uuid\) from public, anon, service_role/i);
  assert.match(migration, /revoke all on function public\.innerme_release_benchmark_run_claim\(uuid, uuid\) from public, anon, service_role/i);
  assert.match(migration, /revoke all on function public\.innerme_update_benchmark_run_summary\(uuid, uuid, jsonb\) from public, anon, service_role/i);
  assert.match(migration, /grant execute on function public\.innerme_update_benchmark_run_summary\(uuid, uuid, jsonb\) to authenticated/i);
  assert.match(migration, /grant execute on function public\.innerme_claim_benchmark_run\(uuid, uuid, boolean\) to authenticated/i);
  assert.match(migration, /grant execute on function public\.innerme_renew_benchmark_run_claim\(uuid, uuid\) to authenticated/i);
  assert.match(migration, /grant execute on function public\.innerme_release_benchmark_run_claim\(uuid, uuid\) to authenticated/i);

  const summaryRpcStart = migration.indexOf("create or replace function public.innerme_update_benchmark_run_summary");
  const summaryRpcEnd = migration.indexOf("-- Run summaries may be changed only", summaryRpcStart);
  assert.ok(summaryRpcStart >= 0 && summaryRpcEnd > summaryRpcStart);
  const summaryRpc = migration.slice(summaryRpcStart, summaryRpcEnd);
  assert.ok(summaryRpc.includes("security definer"));
  assert.ok(summaryRpc.includes("set search_path = ''"));
  assert.ok(summaryRpc.includes("run_row.execution_claim_token = p_claim_token"));
  assert.ok(summaryRpc.includes("run_row.execution_claimed_by = v_user_id"));
  assert.ok(summaryRpc.includes("run_row.execution_claim_expires_at > pg_catalog.clock_timestamp()"));
  assert.ok(summaryRpc.includes("where update_key.key not in"));
  assert.ok(summaryRpc.includes("Unsupported benchmark summary field"));
});

test("authenticated readers cannot retrieve worker fencing tokens", () => {
  assert.match(migration, /revoke select on table public\.innerme_evaluation_runs from authenticated/i);
  assert.match(migration, /revoke select on table public\.innerme_evaluation_results from authenticated/i);
  const runReadColumns = migration.match(
    /grant select \(([^)]*)\) on table public\.innerme_evaluation_runs to authenticated/i,
  );
  const resultReadColumns = migration.match(
    /grant select \(([^)]*)\) on table public\.innerme_evaluation_results to authenticated/i,
  );
  assert.ok(runReadColumns, "authenticated admins need the run fields used by the Edge Function and dashboard");
  assert.ok(resultReadColumns, "authenticated admins need the result fields used by the Edge Function and dashboard");
  assert.ok(!runReadColumns[1].includes("execution_claim_"));
  assert.ok(!resultReadColumns[1].includes("execution_claim_"));
});

test("authenticated run writes cannot forge claim metadata", () => {
  assert.match(migration, /revoke update on table public\.innerme_evaluation_runs from authenticated/i);
  assert.match(migration, /revoke insert on table public\.innerme_evaluation_runs from authenticated/i);
  const insertColumns = migration.match(
    /grant insert \(([^)]*)\) on table public\.innerme_evaluation_runs to authenticated/i,
  );
  assert.ok(insertColumns, "the Edge Function needs a restricted run-insert column grant");
  const writableInsertColumns = insertColumns[1]
    .split(",")
    .map((column) => column.trim().toLowerCase());
  assert.ok(writableInsertColumns.includes("created_by"));
  assert.ok(writableInsertColumns.includes("case_manifest"));
  assert.ok(!writableInsertColumns.some((column) => column.startsWith("execution_claim_")));

  assert.doesNotMatch(
    migration,
    /grant update \([\s\S]*?\) on table public\.innerme_evaluation_runs to authenticated/i,
    "summary changes must use the fenced RPC, not direct table UPDATE",
  );
});

test("concurrent new-run requests are serialized by owner and benchmark protocol", () => {
  assert.match(migration, /pg_advisory_xact_lock\(/);
  assert.match(migration, /hashtextextended\(/);
  assert.match(migration, /p_discard_if_conflict boolean default false/);
  assert.match(migration, /not exists \([\s\S]*?innerme_evaluation_results/);
  assert.match(benchmarkRuntime, /p_discard_if_conflict: !existingRun/);
});

test("the Edge Function acquires a claim before reading saved cases or requesting providers", () => {
  const claimIndex = benchmarkRuntime.indexOf('.rpc("innerme_claim_benchmark_run"');
  const savedResultsIndex = benchmarkRuntime.indexOf('from("innerme_evaluation_results")', claimIndex);
  const providerIndex = benchmarkRuntime.indexOf("guardedGeminiFetch");
  assert.ok(claimIndex >= 0, "a run claim RPC is required");
  assert.ok(savedResultsIndex > claimIndex, "saved progress must be read after claiming the run");
  assert.ok(providerIndex > claimIndex, "provider calls must occur after claiming the run");
  assert.match(benchmarkRuntime, /provider_request_skipped: true/);
});

test("result writes and summary RPC calls carry the active fencing token", () => {
  assert.ok((benchmarkRuntime.match(/execution_claim_token: runClaimToken/g) || []).length >= 2);
  assert.ok((benchmarkRuntime.match(/\.rpc\("innerme_update_benchmark_run_summary"/g) || []).length >= 2);
  assert.ok((benchmarkRuntime.match(/p_claim_token: runClaimToken/g) || []).length >= 2);
  assert.doesNotMatch(benchmarkRuntime, /\.eq\("execution_claim_token", runClaimToken\)/);
  assert.match(benchmarkRuntime, /innerme_renew_benchmark_run_claim/);
  assert.match(migration, /before insert or update or delete on public\.innerme_evaluation_results/i);
  assert.match(migration, /v_row_token is distinct from v_active_token/i);
  assert.match(migration, /run_row\.execution_claim_token = p_claim_token/);
  assert.match(migration, /run_row\.execution_claim_expires_at > pg_catalog\.clock_timestamp\(\)/);
  assert.match(migration, /where update_key\.key not in/);
  assert.match(migration, /Unsupported benchmark summary field/);
});

test("fencing tokens are bound to the authenticated claim owner", () => {
  assert.match(migration, /old\.execution_claimed_by is distinct from auth\.uid\(\)/);
  assert.match(migration, /v_active_claimed_by is distinct from v_user_id/);
});

test("claim takeover does not let expired workers update run summaries", () => {
  assert.match(migration, /new\.execution_claim_token is distinct from old\.execution_claim_token/i);
  assert.match(migration, /old\.execution_claim_expires_at <= pg_catalog\.clock_timestamp\(\)/);
  assert.match(migration, /old\.execution_claim_token is null/);
  assert.match(migration, /InnerMe benchmark run claim is missing or stale; summary update rejected/);
  assert.match(migration, /InnerMe benchmark claim is stale; result write rejected/);
});


test("claim metadata can only be changed by the SECURITY DEFINER RPC owner", () => {
  assert.match(migration, /v_claim_metadata_changed/);
  assert.match(migration, /if tg_op = 'INSERT' then[\s\S]*?new\.execution_claim_token is not null/);
  assert.match(migration, /before insert or update on public\.innerme_evaluation_runs/i);
  assert.match(migration, /current_user is distinct from v_claim_rpc_owner/);
  assert.match(migration, /claim metadata may only be changed through the claim RPCs/);
});

test("the disposable fixture matches Supabase service_role BYPASSRLS semantics", () => {
  assert.match(integrationScript, /create role service_role nologin bypassrls/i);
  assert.doesNotMatch(integrationScript, /^do \$(?!\$)/m);
  assert.doesNotMatch(integrationScript, /^\$;$/m);
});

test("trigger-only guard functions are not executable by API roles", () => {
  assert.match(migration, /revoke all on function public\.innerme_guard_benchmark_run_claim_update\(\) from public, anon, authenticated, service_role/i);
  assert.match(migration, /revoke all on function public\.innerme_guard_benchmark_result_claim\(\) from public, anon, authenticated, service_role/i);
  assert.match(snapshotMigration, /revoke all on function public\.innerme_guard_benchmark_run_snapshot\(\) from public, anon, authenticated, service_role/i);
  assert.doesNotMatch(snapshotMigration, /grant execute on function public\.innerme_guard_benchmark_run_snapshot\(\) to service_role/i);
});
