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
