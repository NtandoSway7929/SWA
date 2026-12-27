"use strict";

(() => {
  const panel = document.getElementById("manual-evidence-panel");
  const form = document.getElementById("manual-evidence-form");
  const claim = document.getElementById("evidence-claim");
  const source = document.getElementById("evidence-source");
  const type = document.getElementById("evidence-type");
  const context = document.getElementById("evidence-context");
  const category = document.getElementById("evidence-category");
  const assessment = document.getElementById("evidence-assessment");
  const findingGroup = document.getElementById("evidence-finding-group");
  const supportIds = document.getElementById("evidence-support");
  const clear = document.getElementById("clear-evidence");
  const status = document.getElementById("evidence-status");
  const list = document.getElementById("evidence-list");

  if (!panel || !form || !claim || !source || !type || !context ||
      !category || !assessment || !findingGroup || !supportIds ||
      !clear || !status || !list) return;

  const core = window.BOFManualEvidence;
  if (!core || typeof core.add !== "function" || !core.labels) {
    panel.hidden = true;
    return;
  }

  let active = null;
  let notes = [];

  function publish() {
    window.dispatchEvent(new CustomEvent("bof:manual-evidence-updated", {
      detail: { active, notes: notes.slice() }
    }));
  }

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
      publish();
      return;
    }
    for (const note of notes) {
      const card = document.createElement("article");
      card.className = "evidence-card";
      const heading = document.createElement("h4");
      heading.textContent = note.claim;
      const id = document.createElement("p");
      id.className = "evidence-id";
      id.textContent = "Evidence ID: " + note.evidence_id;
      const classification = document.createElement("p");
      classification.className = "evidence-classification";
      classification.textContent = core.labels[note.evidence_type] + " · " + note.classification;
      const grouping = document.createElement("p");
      grouping.textContent = note.category === "unclassified"
        ? "Finding category: not classified"
        : "Finding: " + note.category.replace(/_/g, " ") + " · " + note.assessment.replace(/_/g, " ");
      const provenance = document.createElement("p");
      provenance.textContent = "Visitor-entered. Not independently verified by BOF.";
      const detail = document.createElement("p");
      detail.textContent = note.context || "No additional context supplied.";
      const link = document.createElement("a");
      link.href = note.source_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = note.source_url;
      card.append(heading, id, classification, grouping, provenance, detail, link);
      if (note.supporting_evidence_ids.length) {
        const support = document.createElement("p");
        support.textContent = "Supports / supported by: " + note.supporting_evidence_ids.join(", ");
        card.append(support);
      }
      list.append(card);
    }
    publish();
  }

  function reset() {
    active = null;
    notes = [];
    form.reset();
    status.textContent = "";
    status.hidden = true;
    render();
    panel.hidden = true;
    window.dispatchEvent(new CustomEvent("bof:manual-evidence-reset"));
  }

  window.addEventListener("bof:candidate-decision", (event) => {
    const detail = event && event.detail;
    if (!detail || detail.decision !== "confirm" || !detail.requestId ||
        !detail.candidateId || !detail.identityConfirmationId ||
        !detail.candidate || detail.candidate.candidate_state !== "confirmed_by_user") {
      reset();
      return;
    }
    active = {
      request_id: detail.requestId,
      candidate_id: detail.candidateId,
      identity_confirmation_id: detail.identityConfirmationId,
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
    const parsedSupportIds = supportIds.value
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const result = core.add({
      claim: claim.value,
      source_url: source.value,
      evidence_type: type.value,
      context: context.value,
      category: category.value,
      assessment: assessment.value,
      finding_label: findingGroup.value,
      supporting_evidence_ids: parsedSupportIds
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
