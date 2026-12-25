"use strict";

(() => {
  const panel = document.getElementById("manual-evidence-panel");
  const form = document.getElementById("manual-evidence-form");
  const claim = document.getElementById("evidence-claim");
  const source = document.getElementById("evidence-source");
  const type = document.getElementById("evidence-type");
  const context = document.getElementById("evidence-context");
  const clear = document.getElementById("clear-evidence");
  const status = document.getElementById("evidence-status");
  const list = document.getElementById("evidence-list");

  if (!panel || !form || !claim || !source || !type || !context ||
      !clear || !status || !list) return;

  const core = window.BOFManualEvidence;
  if (!core || typeof core.add !== "function" || !core.labels) {
    panel.hidden = true;
    return;
  }

  let active = null;
  let notes = [];

  function message(text) {
    status.textContent = text;
    status.hidden = false;
  }

  function render() {
    list.replaceChildren();
    if (!notes.length) {
      const empty = document.createElement("p");
      empty.className = "candidate-empty";
      empty.textContent = "No evidence notes have been added.";
      list.append(empty);
      return;
    }
    for (const note of notes) {
      const card = document.createElement("article");
      card.className = "evidence-card";
      const heading = document.createElement("h4");
      heading.textContent = note.claim;
      const classification = document.createElement("p");
      classification.className = "evidence-classification";
      classification.textContent = core.labels[note.evidence_type];
      const provenance = document.createElement("p");
      provenance.textContent = "Visitor-entered. Not independently verified.";
      const detail = document.createElement("p");
      detail.textContent = note.context || "No additional context supplied.";
      const link = document.createElement("a");
      link.href = note.source_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = note.source_url;
      card.append(heading, classification, provenance, detail, link);
      list.append(card);
    }
  }

  function reset() {
    active = null;
    notes = [];
    form.reset();
    status.textContent = "";
    status.hidden = true;
    render();
    panel.hidden = true;
  }

  window.addEventListener("bof:candidate-decision", (event) => {
    const detail = event && event.detail;
    if (!detail || detail.decision !== "confirm" || !detail.requestId ||
        !detail.candidateId || !detail.candidate ||
        detail.candidate.candidate_state !== "confirmed_by_user") {
      reset();
      return;
    }
    active = {
      request_id: detail.requestId,
      candidate_id: detail.candidateId,
      candidate: detail.candidate
    };
    notes = [];
    form.reset();
    status.textContent = "";
    status.hidden = true;
    render();
    panel.hidden = false;
  });

  window.addEventListener("bof:local-review-reset", reset);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = core.add({
      claim: claim.value,
      source_url: source.value,
      evidence_type: type.value,
      context: context.value
    }, active, notes);
    if (!result.ok) {
      message(result.reason || "Evidence note could not be added.");
      return;
    }
    notes = [...notes, result.note];
    form.reset();
    render();
    message("Evidence note added. It remains in this page only and has not been independently verified.");
  });

  clear.addEventListener("click", () => {
    notes = [];
    form.reset();
    render();
    message("Local evidence notes cleared.");
  });

  window.addEventListener("pagehide", reset);
})();
