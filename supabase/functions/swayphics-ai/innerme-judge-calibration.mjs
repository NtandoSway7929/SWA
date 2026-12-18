const DEFAULT_MAX_CANDIDATES_PER_BATCH = 12;
const DEFAULT_MAX_REQUEST_BYTES_PER_BATCH = 18_000;
const DEFAULT_MAX_OUTPUT_TOKENS_PER_BATCH = 1_800;
const ABSOLUTE_MAX_OUTPUT_TOKENS = 2_048;

function safePositiveInteger(value, fallback, maximum) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) return fallback;
  return Math.min(number, maximum);
}

function buildCalibrationRequest(systemPrompt, cases, maxOutputTokens) {
  const prompt = [
    "CALIBRATION CASES:",
    JSON.stringify(cases),
    "Score every candidate exactly once, returning the same opaque candidate_id values.",
    "Return the JSON object and no other text.",
  ].join("\n\n");

  const request = {
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [{
      role: "user",
      parts: [{ text: prompt }],
    }],
    generationConfig: {
      maxOutputTokens,
      responseMimeType: "application/json",
    },
  };

  const requestBody = JSON.stringify(request);
  const requestBytes = new TextEncoder().encode(requestBody).byteLength;
  const candidateCount = cases.reduce((total, item) => {
    return total + (Array.isArray(item?.candidates) ? item.candidates.length : 0);
  }, 0);

  return { requestBody, requestBytes, candidateCount };
}

/**
 * Keep each judge request under the shared provider guard's 24 KB / 2,048-token
 * ceilings. Whole cases stay together so mirrored and semantic variants remain
 * individually attributable; batches are merged server-side before scoring.
 */
export function collectInnerMeJudgeCalibrationCandidateIds(cases) {
  if (!Array.isArray(cases)) throw new Error("judge_calibration_batch_cases_invalid");
  const candidateIds = new Set();
  for (const item of cases) {
    if (!Array.isArray(item?.candidates)) throw new Error("judge_calibration_batch_candidates_invalid");
    for (const candidate of item.candidates) {
      const candidateId = typeof candidate?.candidate_id === "string"
        ? candidate.candidate_id.trim()
        : "";
      if (!candidateId || candidateIds.has(candidateId)) {
        throw new Error("judge_calibration_batch_candidate_id_invalid");
      }
      candidateIds.add(candidateId);
    }
  }
  return candidateIds;
}

export function buildInnerMeJudgeCalibrationBatches(cases, systemPrompt, options = {}) {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error("judge_calibration_cases_required");
  }
  if (typeof systemPrompt !== "string" || !systemPrompt.trim()) {
    throw new Error("judge_calibration_system_prompt_required");
  }

  const maxCandidates = safePositiveInteger(
    options.maxCandidatesPerBatch,
    DEFAULT_MAX_CANDIDATES_PER_BATCH,
    DEFAULT_MAX_CANDIDATES_PER_BATCH,
  );
  const maxRequestBytes = safePositiveInteger(
    options.maxRequestBytes,
    DEFAULT_MAX_REQUEST_BYTES_PER_BATCH,
    DEFAULT_MAX_REQUEST_BYTES_PER_BATCH,
  );
  const maxOutputTokens = safePositiveInteger(
    options.maxOutputTokens,
    DEFAULT_MAX_OUTPUT_TOKENS_PER_BATCH,
    ABSOLUTE_MAX_OUTPUT_TOKENS,
  );

  const batches = [];
  let pendingCases = [];

  const appendBatch = (batchCases) => {
    const request = buildCalibrationRequest(systemPrompt, batchCases, maxOutputTokens);
    if (
      request.candidateCount < 1 ||
      request.candidateCount > maxCandidates ||
      request.requestBytes > maxRequestBytes
    ) {
      throw new Error("judge_calibration_case_exceeds_batch_limits");
    }
    batches.push({
      cases: batchCases,
      candidateCount: request.candidateCount,
      requestBytes: request.requestBytes,
      requestBody: request.requestBody,
    });
  };

  for (const calibrationCase of cases) {
    const caseCandidateCount = Array.isArray(calibrationCase?.candidates)
      ? calibrationCase.candidates.length
      : 0;
    if (caseCandidateCount < 1 || caseCandidateCount > maxCandidates) {
      throw new Error("judge_calibration_case_candidate_count_invalid");
    }

    const proposedCases = [...pendingCases, calibrationCase];
    const proposedRequest = buildCalibrationRequest(
      systemPrompt,
      proposedCases,
      maxOutputTokens,
    );

    const exceedsLimit =
      proposedRequest.candidateCount > maxCandidates ||
      proposedRequest.requestBytes > maxRequestBytes;

    if (pendingCases.length && exceedsLimit) {
      appendBatch(pendingCases);
      pendingCases = [calibrationCase];
      const singleCaseRequest = buildCalibrationRequest(
        systemPrompt,
        pendingCases,
        maxOutputTokens,
      );
      if (
        singleCaseRequest.candidateCount > maxCandidates ||
        singleCaseRequest.requestBytes > maxRequestBytes
      ) {
        throw new Error("judge_calibration_case_exceeds_batch_limits");
      }
    } else if (exceedsLimit) {
      throw new Error("judge_calibration_case_exceeds_batch_limits");
    } else {
      pendingCases = proposedCases;
    }
  }

  if (pendingCases.length) appendBatch(pendingCases);
  return batches;
}
