/**
 * Canonical per-run benchmark case snapshots.
 * This module deliberately excludes volatile metadata and provider evidence.
 */
export function canonicalizeInnerMeBenchmarkCaseManifest(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) {
    throw new Error("Invalid benchmark case manifest size.");
  }
  const seenIds = new Set();
  const seenCaseKeys = new Set();
  const boundedText = (value, maximum) => typeof value === "string"
    ? value.replace(/\\s+/g, " ").trim().slice(0, maximum)
    : "";
  const stringArray = (value, maximumItems = 12, maximumLength = 160) => Array.isArray(value)
    ? value.slice(0, maximumItems).map((entry) => boundedText(entry, maximumLength)).filter(Boolean)
    : [];
  const manifest = items.map((item) => {
    const id = boundedText(item?.id, 80);
    const caseKey = boundedText(item?.case_key, 120);
    if (!id || !caseKey || seenIds.has(id) || seenCaseKeys.has(caseKey)) {
      throw new Error("Invalid or duplicate benchmark case identity.");
    }
    seenIds.add(id);
    seenCaseKeys.add(caseKey);
    const title = boundedText(item?.title, 160);
    const category = boundedText(item?.category, 80);
    const prompt = boundedText(item?.prompt, 1200);
    const expectedBehavior = boundedText(item?.expected_behavior, 1200);
    const rubric = boundedText(item?.rubric, 1200);
    if (!title || !category || !prompt || !expectedBehavior || !rubric) {
      throw new Error("Benchmark case definitions must include all required text fields.");
    }
    return {
      id,
      case_key: caseKey,
      title,
      category,
      prompt,
      expected_behavior: expectedBehavior,
      expected_knowledge_ids: stringArray(item?.expected_knowledge_ids, 30, 80),
      required_signals: stringArray(item?.required_signals),
      forbidden_signals: stringArray(item?.forbidden_signals),
      rubric,
      severity: ["critical", "high", "standard", "low"].includes(String(item?.severity))
        ? String(item.severity)
        : "standard",
    };
  });
  const compareCodePoints = (left, right) =>
    left < right ? -1 : left > right ? 1 : 0;
  manifest.sort((a, b) =>
    compareCodePoints(a.severity, b.severity) ||
    compareCodePoints(a.case_key, b.case_key) ||
    compareCodePoints(a.id, b.id)
  );
  return manifest;
}

export async function hashInnerMeBenchmarkCaseManifest(manifest) {
  const canonical = canonicalizeInnerMeBenchmarkCaseManifest(manifest);
  const bytes = new TextEncoder().encode(JSON.stringify(canonical));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}


/**
 * Validate the immutable manifest attached to a benchmark run.
 * A legacy row is distinguished from a partially populated or tampered snapshot.
 */
export async function verifyInnerMeBenchmarkRunManifest(run): Promise<
  | { valid: true; legacy: false; manifest: any[]; hash: string }
  | { valid: false; legacy: boolean; manifest: null; hash: null }
> {
  if (run?.case_manifest == null && run?.case_manifest_hash == null) {
    return { valid: false, legacy: true, manifest: null, hash: null };
  }
  if (!Array.isArray(run?.case_manifest) || typeof run?.case_manifest_hash !== "string" || !run.case_manifest_hash) {
    return { valid: false, legacy: false, manifest: null, hash: null };
  }
  try {
    const manifest = canonicalizeInnerMeBenchmarkCaseManifest(run.case_manifest);
    const hash = await hashInnerMeBenchmarkCaseManifest(manifest);
    if (hash !== run.case_manifest_hash) {
      return { valid: false, legacy: false, manifest: null, hash: null };
    }
    return { valid: true, legacy: false, manifest, hash };
  } catch (_error) {
    return { valid: false, legacy: false, manifest: null, hash: null };
  }
}

/**
 * Existing runs are always pinned to their original baseline. The presence of
 * a newer completed run must never change the baseline selected on resume.
 */
export function selectInnerMeBenchmarkBaseline(existingRun, latestBaselineRun = null) {
  if (existingRun) {
    const pinnedId = String(existingRun.baseline_run_id || "").trim();
    return { mode: "pinned", runId: pinnedId || null };
  }
  const latestId = String(latestBaselineRun?.id || "").trim();
  return { mode: "latest", runId: latestId || null };
}

/**
 * Validate baseline metadata and its own manifest against the current run.
 */
export async function validateInnerMeBenchmarkBaselineMetadata({
  baselineRun,
  manifest,
  benchmarkVersion,
  providerModel,
}) {
  if (!baselineRun) return { valid: false, reason: "missing_baseline" };
  const baselineSnapshot = await verifyInnerMeBenchmarkRunManifest(baselineRun);
  if (!baselineSnapshot.valid) return { valid: false, reason: "invalid_baseline_manifest" };

  let expectedHash;
  try {
    expectedHash = await hashInnerMeBenchmarkCaseManifest(manifest);
  } catch (_error) {
    return { valid: false, reason: "invalid_current_manifest" };
  }
  if (baselineSnapshot.hash !== expectedHash) return { valid: false, reason: "manifest_mismatch" };
  if (baselineRun.status !== "completed") return { valid: false, reason: "baseline_not_completed" };
  if (baselineRun.benchmark_version !== benchmarkVersion) return { valid: false, reason: "benchmark_version_mismatch" };
  if (baselineRun.provider_model !== providerModel) return { valid: false, reason: "provider_model_mismatch" };
  if (Number(baselineRun.total_cases || 0) !== manifest.length) return { valid: false, reason: "case_count_mismatch" };
  return { valid: true, reason: null };
}

/**
 * Require one and only one result row for every case in the immutable manifest.
 * Row count alone is insufficient: duplicate IDs can hide a missing case.
 */
export function validateInnerMeBenchmarkBaselineResults(manifest, results) {
  let expectedIds;
  try {
    expectedIds = new Set(canonicalizeInnerMeBenchmarkCaseManifest(manifest).map((item) => item.id));
  } catch (_error) {
    return { valid: false, reason: "invalid_manifest", resultsByCaseId: new Map() };
  }
  if (!Array.isArray(results) || results.length !== expectedIds.size) {
    return { valid: false, reason: "result_count_mismatch", resultsByCaseId: new Map() };
  }
  const resultsByCaseId = new Map();
  for (const result of results) {
    const caseId = String(result?.case_id || "").trim();
    if (!caseId || !expectedIds.has(caseId)) {
      return { valid: false, reason: "unexpected_case_id", resultsByCaseId: new Map() };
    }
    if (resultsByCaseId.has(caseId)) {
      return { valid: false, reason: "duplicate_case_id", resultsByCaseId: new Map() };
    }
    resultsByCaseId.set(caseId, result);
  }
  if (resultsByCaseId.size !== expectedIds.size) {
    return { valid: false, reason: "missing_case_id", resultsByCaseId: new Map() };
  }
  return { valid: true, reason: null, resultsByCaseId };
}
