"use strict";

(() => {
  const identifier = document.getElementById("business-identifier");
  const location = document.getElementById("business-location");
  const previewButton = document.getElementById("preview-discovery");
  const clearButton = document.getElementById("clear-discovery");
  const status = document.getElementById("discovery-status");
  const candidatePanel = document.getElementById("candidate-panel");
  const candidateName = document.getElementById("candidate-name");
  const candidateUrl = document.getElementById("candidate-url");
  const addCandidateButton = document.getElementById("add-candidate");
  const candidateStatus = document.getElementById("candidate-status");
  const candidateList = document.getElementById("candidate-list");
  const resetDecisionsButton = document.getElementById("reset-candidate-decisions");

  if (!identifier || !location || !previewButton || !clearButton || !status ||
      !candidatePanel || !candidateName || !candidateUrl || !addCandidateButton ||
      !candidateStatus || !candidateList || !resetDecisionsButton) return;

  function renderMessage(container, title, messages) {
    const heading = document.createElement("h3");
    heading.textContent = title;
    container.replaceChildren(heading);
    for (const message of messages) {
      const paragraph = document.createElement("p");
      paragraph.textContent = message;
      container.append(paragraph);
    }
    container.hidden = false;
  }

  const discoveryCore = window.BOFDiscoveryCore;
  if (!discoveryCore || typeof discoveryCore.validateIntake !== "function" ||
      typeof discoveryCore.normaliseCandidate !== "function" ||
      typeof discoveryCore.presentCandidates !== "function" ||
      typeof discoveryCore.confirmIdentity !== "function" ||
      !Number.isInteger(discoveryCore.MAX_CANDIDATES)) {
    previewButton.disabled = true;
    addCandidateButton.disabled = true;
    renderMessage(status, "Preview unavailable", [
      "The local discovery component could not be loaded. Refresh the page or try again later.",
      "No search has been performed and no details have been sent."
    ]);
    return;
  }

  let currentRequestId = "";
  let candidateSequence = 0;
  let candidates = [];
  let decisions = [];

  function renderCandidates() {
    candidateList.replaceChildren();
    resetDecisionsButton.hidden = decisions.length === 0;
    const visible = discoveryCore.presentCandidates(candidates, currentRequestId);
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "candidate-empty";
      empty.textContent = "No candidate has been added yet. Add a public page you already know to review its identity.";
      candidateList.append(empty);
      return;
    }

    for (const candidate of visible) {
      const card = document.createElement("article");
      card.className = "candidate-card";
      const heading = document.createElement("h4");
      heading.textContent = candidate.display_name;
      const locationText = document.createElement("p");
      locationText.textContent = candidate.location_label || "Location not separately specified";
      const source = document.createElement("a");
      source.href = candidate.source_url;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = "Open supplied public page";
      const state = document.createElement("p");
      state.className = "candidate-state";
      const decision = decisions.find((item) =>
        item.request_id === currentRequestId && item.candidate_id === candidate.candidate_id
      );
      const confirmedCandidate = decisions.find((item) =>
        item.request_id === currentRequestId && item.decision === "confirm"
      );
      state.textContent = decision
        ? (decision.decision === "confirm"
            ? "Selected by you. This does not verify ownership or independently verify the business."
            : "Rejected by you. This candidate will not be used.")
        : confirmedCandidate
          ? "Another candidate is already selected. Use Review candidate decisions again to reopen the list; this clears any evidence notes and report from the current selection."
          : "Awaiting your decision. No public-source inspection has taken place.";

      const actions = document.createElement("div");
      actions.className = "candidate-actions";
      if (!decision && !confirmedCandidate) {
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.className = "primary-button";
        confirm.textContent = "This is the right business";
        confirm.addEventListener("click", () => decide(candidate.candidate_id, "confirm"));
        const reject = document.createElement("button");
        reject.type = "button";
        reject.className = "secondary-button";
        reject.textContent = "Not this business";
        reject.addEventListener("click", () => decide(candidate.candidate_id, "reject"));
        actions.append(confirm, reject);
      }
      card.append(heading, locationText, source, state, actions);
      candidateList.append(card);
    }
  }

  function decide(candidateId, decision) {
    const result = discoveryCore.confirmIdentity(currentRequestId, candidates, candidateId, decision, decisions);
    if (!result.ok) {
      renderMessage(candidateStatus, "Decision unavailable", [
        result.state === "review_already_confirmed"
          ? "A candidate is already selected. Use Review candidate decisions again to clear the current selection, evidence notes and report before changing the selection."
          : "This candidate is no longer awaiting a decision. Start a new preview and try again."
      ]);
      return;
    }
    decisions = decisions.filter((item) =>
      !(item && item.request_id === currentRequestId && item.candidate_id === candidateId)
    );
    decisions.push(result.confirmation);
    const identityConfirmationId = decision === "confirm"
      ? "local-confirmation-" + currentRequestId + "-" + candidateId
      : "";
    window.dispatchEvent(new CustomEvent("bof:candidate-decision", { detail: {
      requestId: currentRequestId, candidateId, decision,
      identityConfirmationId,
      candidate: { ...candidates.find((item) => item.candidate_id === candidateId), candidate_state: decision === "confirm" ? "confirmed_by_user" : "rejected_by_user" }
    }}));
    renderCandidates();
    renderMessage(candidateStatus,
      decision === "confirm" ? "Business selected" : "Candidate rejected",
      decision === "confirm"
        ? [
            "You selected this candidate for the next stage.",
            "This selection is not proof of ownership, domain control or independently verified identity.",
            "No website was fetched, no search was performed and nothing was saved or transmitted."
          ]
        : [
            "This candidate has been excluded from this local review.",
            "No search was performed and nothing was saved or transmitted."
          ]);
  }

  previewButton.addEventListener("click", () => {
    const validation = discoveryCore.validateIntake({
      identifier: identifier.value,
      location: location.value
    });
    if (!validation.ok) {
      candidatePanel.hidden = true;
      renderMessage(status, "Check the business details", [
        ...validation.errors,
        "Nothing has been searched or sent."
      ]);
      if (!identifier.value.trim() || identifier.value.trim().length > 500) identifier.focus();
      else location.focus();
      return;
    }

    window.dispatchEvent(new CustomEvent("bof:local-review-reset"));
    currentRequestId = "local-" + Date.now() + "-" + (++candidateSequence);
    candidates = [];
    decisions = [];
    candidateList.replaceChildren();
    candidateStatus.replaceChildren();
    candidateStatus.hidden = true;

    const supplied = validation.value;
    candidateName.value = supplied.identifier_type === "business_name" ? supplied.identifier : "";
    candidateUrl.value = supplied.identifier_type === "public_url" ? supplied.identifier : "";
    renderMessage(status, "Local discovery workspace ready", [
      (supplied.identifier_type === "public_url" ? "Public URL supplied: " : "Business name supplied: ") + supplied.identifier,
      "Location supplied: " + supplied.location,
      "Your details passed local validation.",
      "No search or public-source inspection has taken place. To exercise identity review, add a public page you already know below.",
      "Your entries and decisions remain in this page only and are cleared when you select Clear or leave the page."
    ]);
    candidatePanel.hidden = false;
    renderCandidates();
    candidateName.focus();
  });

  addCandidateButton.addEventListener("click", () => {
    if (candidates.length >= discoveryCore.MAX_CANDIDATES) {
      renderMessage(candidateStatus, "Candidate limit reached", [
        "A maximum of " + discoveryCore.MAX_CANDIDATES + " candidates can be reviewed in one local session.",
        "Clear the review or start a new preview before adding another candidate."
      ]);
      return;
    }
    if (!currentRequestId) {
      renderMessage(candidateStatus, "Start with the business details", [
        "Preview the business name or URL and location before adding a candidate."
      ]);
      return;
    }
    const name = candidateName.value.trim();
    const url = candidateUrl.value.trim();
    if (!name || !url) {
      renderMessage(candidateStatus, "Candidate details needed", [
        "Enter the candidate's business name and public HTTP or HTTPS page URL."
      ]);
      if (!name) candidateName.focus();
      else candidateUrl.focus();
      return;
    }

    const candidateId = "manual-" + (++candidateSequence);
    const normalised = discoveryCore.normaliseCandidate({
      candidate_id: candidateId,
      display_name: name,
      location_label: location.value.trim(),
      source_url: url,
      supporting_signals: []
    }, {
      request_id: currentRequestId,
      source_class: "user_supplied",
      source_provider: "visitor-submitted"
    });

    if (!normalised.ok) {
      renderMessage(candidateStatus, "Candidate could not be added", [
        normalised.reason || "Check the business name and public URL.",
        "Only valid HTTP or HTTPS URLs without embedded credentials are accepted. This check does not establish that a URL is safe to fetch."
      ]);
      candidateUrl.focus();
      return;
    }
    if (candidates.some((item) => item.source_url === normalised.candidate.source_url)) {
      renderMessage(candidateStatus, "Candidate already added", [
        "That public page is already in this local review."
      ]);
      return;
    }

    const priorDecisionCount = decisions.length;
    window.dispatchEvent(new CustomEvent("bof:local-review-reset"));
    candidates.push(normalised.candidate);
    decisions = [];
    candidateName.value = "";
    candidateUrl.value = "";
    candidateStatus.replaceChildren();
    candidateStatus.hidden = true;
    renderCandidates();
    if (priorDecisionCount) {
      renderMessage(candidateStatus, "Candidate list updated", [
        "Earlier identity decisions were cleared because the candidate set changed.",
        "Review the updated list and make a fresh decision."
      ]);
    }
    candidateName.focus();
  });

  resetDecisionsButton.addEventListener("click", () => {
    if (!currentRequestId || decisions.length === 0) return;
    window.dispatchEvent(new CustomEvent("bof:local-review-reset"));
    decisions = [];
    renderCandidates();
    renderMessage(candidateStatus, "Candidate decisions reset", [
      "All candidates are available for a fresh decision.",
      "Any evidence notes and local report from the previous selection have been cleared."
    ]);
  });

  clearButton.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("bof:local-review-reset"));
    identifier.value = "";
    location.value = "";
    candidateName.value = "";
    candidateUrl.value = "";
    currentRequestId = "";
    candidates = [];
    decisions = [];
    candidateList.replaceChildren();
    status.replaceChildren();
    status.hidden = true;
    candidateStatus.replaceChildren();
    candidateStatus.hidden = true;
    candidatePanel.hidden = true;
    resetDecisionsButton.hidden = true;
    identifier.focus();
  });
})();
