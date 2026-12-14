import {
  canonicalizeInnerMeBenchmarkCaseManifest,
  hashInnerMeBenchmarkCaseManifest,
  selectInnerMeBenchmarkBaseline,
  validateInnerMeBenchmarkBaselineMetadata,
  validateInnerMeBenchmarkBaselineResults,
  verifyInnerMeBenchmarkRunManifest,
} from "./innerme-benchmark-manifest.mjs";

const CASE_A = {
  id: "case-a",
  case_key: "alpha",
  title: "Alpha",
  category: "grounding",
  prompt: "Answer from evidence",
  expected_behavior: "Cite relevant evidence",
  expected_knowledge_ids: ["knowledge-a"],
  required_signals: ["evidence"],
  forbidden_signals: ["invented"],
  rubric: "Must be grounded",
  severity: "critical",
};

const CASE_B = {
  ...CASE_A,
  id: "case-b",
  case_key: "beta",
  title: "Beta",
  prompt: "A different prompt",
};

Deno.test("benchmark manifest canonicalization is independent of input order", async () => {
  const first = canonicalizeInnerMeBenchmarkCaseManifest([CASE_A, CASE_B]);
  const second = canonicalizeInnerMeBenchmarkCaseManifest([CASE_B, CASE_A]);
  if (JSON.stringify(first) !== JSON.stringify(second)) throw new Error("Manifest order was not canonical.");
  const firstHash = await hashInnerMeBenchmarkCaseManifest(first);
  const secondHash = await hashInnerMeBenchmarkCaseManifest(second);
  if (firstHash !== secondHash) throw new Error("Equivalent manifests produced different hashes.");
});

Deno.test("benchmark manifest hash changes when an evaluation definition changes", async () => {
  const original = await hashInnerMeBenchmarkCaseManifest([CASE_A]);
  const edited = await hashInnerMeBenchmarkCaseManifest([{ ...CASE_A, rubric: "Changed rubric" }]);
  if (original === edited) throw new Error("Rubric change was not detected.");
});

Deno.test("benchmark manifest rejects duplicate identities and invalid sizes", () => {
  let duplicateRejected = false;
  try { canonicalizeInnerMeBenchmarkCaseManifest([CASE_A, CASE_A]); } catch { duplicateRejected = true; }
  if (!duplicateRejected) throw new Error("Duplicate case IDs were accepted.");
  let emptyRejected = false;
  try { canonicalizeInnerMeBenchmarkCaseManifest([]); } catch { emptyRejected = true; }
  if (!emptyRejected) throw new Error("Empty manifest was accepted.");
});

Deno.test("benchmark manifest bounds stored case fields and excludes unknown fields", () => {
  const result = canonicalizeInnerMeBenchmarkCaseManifest([{
    ...CASE_A,
    prompt: "x".repeat(2000),
    required_signals: Array.from({ length: 20 }, (_, index) => "signal-" + index),
    private_note: "must not persist",
  }])[0];
  if (result.prompt.length !== 1200) throw new Error("Prompt was not bounded.");
  if (result.required_signals.length !== 12) throw new Error("Signal count was not bounded.");
  if ("private_note" in result) throw new Error("Unknown field was retained.");
});

Deno.test("benchmark manifest rejects duplicate case keys and incomplete definitions", () => {
  let duplicateKeyRejected = false;
  try {
    canonicalizeInnerMeBenchmarkCaseManifest([
      CASE_A,
      { ...CASE_B, case_key: CASE_A.case_key },
    ]);
  } catch { duplicateKeyRejected = true; }
  if (!duplicateKeyRejected) throw new Error("Duplicate case keys were accepted.");

  let missingRubricRejected = false;
  try {
    canonicalizeInnerMeBenchmarkCaseManifest([{ ...CASE_A, rubric: "   " }]);
  } catch { missingRubricRejected = true; }
  if (!missingRubricRejected) throw new Error("A case without a rubric was accepted.");
});


Deno.test("legacy runs without a manifest are not resumable snapshots", async () => {
  const legacy = await verifyInnerMeBenchmarkRunManifest({
    case_manifest: null,
    case_manifest_hash: null,
  });
  if (legacy.valid || !legacy.legacy) throw new Error("A legacy run was treated as a valid snapshot.");

  const partial = await verifyInnerMeBenchmarkRunManifest({
    case_manifest: [CASE_A],
    case_manifest_hash: null,
  });
  if (partial.valid || partial.legacy) throw new Error("A partially populated snapshot was misclassified as legacy.");
});

Deno.test("tampered run manifests fail hash verification", async () => {
  const original = canonicalizeInnerMeBenchmarkCaseManifest([CASE_A]);
  const hash = await hashInnerMeBenchmarkCaseManifest(original);
  const verified = await verifyInnerMeBenchmarkRunManifest({
    case_manifest: [{ ...CASE_A, rubric: "Tampered rubric" }],
    case_manifest_hash: hash,
  });
  if (verified.valid || verified.legacy) throw new Error("A tampered manifest passed hash verification.");
});

Deno.test("resumed runs retain their pinned baseline and never fall back to a newer baseline", () => {
  const pinned = selectInnerMeBenchmarkBaseline(
    { baseline_run_id: "original-baseline" },
    { id: "newer-completed-baseline" },
  );
  if (pinned.mode !== "pinned" || pinned.runId !== "original-baseline") {
    throw new Error("A newer baseline replaced the run's pinned baseline.");
  }

  const noBaseline = selectInnerMeBenchmarkBaseline(
    { baseline_run_id: null },
    { id: "newer-completed-baseline" },
  );
  if (noBaseline.mode !== "pinned" || noBaseline.runId !== null) {
    throw new Error("A run created without a baseline acquired a later baseline on resume.");
  }

  const newRun = selectInnerMeBenchmarkBaseline(null, { id: "latest-baseline" });
  if (newRun.mode !== "latest" || newRun.runId !== "latest-baseline") {
    throw new Error("A new run did not select the eligible latest baseline.");
  }
});

Deno.test("a completed baseline is compatible only with the same valid manifest, version and provider", async () => {
  const manifest = canonicalizeInnerMeBenchmarkCaseManifest([CASE_A, CASE_B]);
  const hash = await hashInnerMeBenchmarkCaseManifest(manifest);
  const baselineRun = {
    status: "completed",
    benchmark_version: "benchmark-v1",
    provider_model: "provider-model-v1",
    total_cases: manifest.length,
    case_manifest: manifest,
    case_manifest_hash: hash,
  };
  const accepted = await validateInnerMeBenchmarkBaselineMetadata({
    baselineRun,
    manifest,
    benchmarkVersion: "benchmark-v1",
    providerModel: "provider-model-v1",
  });
  if (!accepted.valid) throw new Error("A complete matching baseline was rejected.");

  const missingBaseline = await validateInnerMeBenchmarkBaselineMetadata({
    baselineRun: null,
    manifest,
    benchmarkVersion: "benchmark-v1",
    providerModel: "provider-model-v1",
  });
  if (missingBaseline.valid || missingBaseline.reason !== "missing_baseline") {
    throw new Error("A missing pinned baseline was treated as compatible.");
  }

  const wrongVersion = await validateInnerMeBenchmarkBaselineMetadata({
    baselineRun: { ...baselineRun, benchmark_version: "benchmark-v0" },
    manifest,
    benchmarkVersion: "benchmark-v1",
    providerModel: "provider-model-v1",
  });
  if (wrongVersion.valid) throw new Error("A baseline from a different benchmark version was accepted.");

  const wrongProvider = await validateInnerMeBenchmarkBaselineMetadata({
    baselineRun: { ...baselineRun, provider_model: "another-provider" },
    manifest,
    benchmarkVersion: "benchmark-v1",
    providerModel: "provider-model-v1",
  });
  if (wrongProvider.valid) throw new Error("A baseline from a different provider was accepted.");

  const wrongManifest = await validateInnerMeBenchmarkBaselineMetadata({
    baselineRun: { ...baselineRun, case_manifest_hash: "0".repeat(64) },
    manifest,
    benchmarkVersion: "benchmark-v1",
    providerModel: "provider-model-v1",
  });
  if (wrongManifest.valid) throw new Error("A baseline with a different manifest hash was accepted.");
});

Deno.test("baseline result validation rejects missing, extra and duplicate case IDs", () => {
  const manifest = canonicalizeInnerMeBenchmarkCaseManifest([CASE_A, CASE_B]);
  const complete = [
    { case_id: "case-a", score: 90 },
    { case_id: "case-b", score: 85 },
  ];
  const accepted = validateInnerMeBenchmarkBaselineResults(manifest, complete);
  if (!accepted.valid || accepted.resultsByCaseId.size !== 2) {
    throw new Error("A complete one-row-per-case baseline was rejected.");
  }

  const duplicate = validateInnerMeBenchmarkBaselineResults(manifest, [
    { case_id: "case-a" },
    { case_id: "case-a" },
  ]);
  if (duplicate.valid || duplicate.reason !== "duplicate_case_id") {
    throw new Error("Duplicate baseline result IDs were accepted.");
  }

  const missing = validateInnerMeBenchmarkBaselineResults(manifest, [{ case_id: "case-a" }]);
  if (missing.valid) throw new Error("A baseline with a missing case result was accepted.");

  const extra = validateInnerMeBenchmarkBaselineResults(manifest, [
    { case_id: "case-a" },
    { case_id: "unexpected-case" },
  ]);
  if (extra.valid) throw new Error("A baseline with an unexpected case ID was accepted.");
});
