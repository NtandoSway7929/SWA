import {
  canonicalizeInnerMeBenchmarkCaseManifest,
  hashInnerMeBenchmarkCaseManifest,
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
