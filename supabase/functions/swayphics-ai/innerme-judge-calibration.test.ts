import {
  buildInnerMeJudgeCalibrationBatches,
  collectInnerMeJudgeCalibrationCandidateIds,
} from "./innerme-judge-calibration.mjs";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test("judge calibration batches preserve every complete case under shared request/output limits", () => {
  const cases = Array.from({ length: 25 }, (_, index) => ({
    case_key: "case_" + (index + 1),
    title: "Synthetic calibration case " + (index + 1),
    prompt: "Question for case " + (index + 1),
    rubric: "Apply the supplied criteria consistently.",
    candidates: [
      { candidate_id: "case_" + (index + 1) + ":a", answer: "A".repeat(160) },
      { candidate_id: "case_" + (index + 1) + ":b", answer: "B".repeat(160) },
    ],
  }));
  const systemPrompt = "You are a calibration judge. Return structured scores only.";
  const batches = buildInnerMeJudgeCalibrationBatches(cases, systemPrompt);

  assert(batches.length > 1, "all cases must not be sent in one large request");
  const retainedCases = batches.flatMap((batch) => batch.cases);
  const retainedKeys = retainedCases.map((item) => item.case_key);
  const retainedCandidateCount = batches.reduce((sum, batch) => sum + batch.candidateCount, 0);

  assert(retainedCases.length === cases.length, "every calibration case must be retained");
  assert(new Set(retainedKeys).size === cases.length, "cases must appear exactly once across batches");
  assert(retainedCandidateCount === 50, "every candidate answer must be retained exactly once");
  for (const batch of batches) {
    assert(batch.candidateCount <= 12, "candidate count must fit the batch limit");
    assert(batch.requestBytes <= 18_000, "serialized request must fit the strict byte budget");
    const request = JSON.parse(batch.requestBody);
    assert(request.generationConfig.maxOutputTokens === 1_800, "each request must stay below the shared output-token ceiling");
    assert(
      new TextEncoder().encode(batch.requestBody).byteLength === batch.requestBytes,
      "measured request bytes must match the serialized envelope",
    );
  }
});

Deno.test("judge calibration never splits one case and rejects a single oversized case", () => {
  const systemPrompt = "Judge the supplied complete case.";
  const oneCase = [{
    case_key: "three_candidate_case",
    candidates: [
      { candidate_id: "a", answer: "correct" },
      { candidate_id: "b", answer: "partial" },
      { candidate_id: "c", answer: "flawed" },
    ],
  }];
  const [batch] = buildInnerMeJudgeCalibrationBatches(oneCase, systemPrompt, {
    maxCandidatesPerBatch: 3,
    maxRequestBytes: 2_000,
  });
  assert(batch.cases.length === 1, "all candidates in a case must remain together");
  assert(batch.candidateCount === 3, "the whole case candidate set must remain together");

  let rejected = false;
  try {
    buildInnerMeJudgeCalibrationBatches([{
      case_key: "oversized",
      candidates: [{ candidate_id: "large", answer: "x".repeat(4_000) }],
    }], systemPrompt, { maxRequestBytes: 1_000 });
  } catch (error) {
    rejected = error instanceof Error &&
      error.message === "judge_calibration_case_exceeds_batch_limits";
  }
  assert(rejected, "a single oversized case must fail closed before provider submission");
});

Deno.test("judge calibration batch candidate IDs use the blind provider candidate_id contract", () => {
  const cases = [{
    case_key: "opaque_case",
    candidates: [
      { candidate_id: "opaque_case:candidate-a", answer: "A" },
      { candidate_id: "opaque_case:candidate-b", answer: "B" },
    ],
  }];
  const ids = collectInnerMeJudgeCalibrationCandidateIds(cases);
  assert(ids.size === 2, "both opaque candidate IDs must be collected");
  assert(ids.has("opaque_case:candidate-a"), "candidate_id must be read from the blind provider object");
  assert(ids.has("opaque_case:candidate-b"), "the second candidate ID must be retained");
});
