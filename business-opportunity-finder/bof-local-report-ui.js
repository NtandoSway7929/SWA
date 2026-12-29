"use strict";

(() => {
  const panel = document.getElementById("local-report-panel");
  const generateButton = document.getElementById("generate-local-report");
  const status = document.getElementById("local-report-status");
  const output = document.getElementById("local-report-output");
  const exportActions = document.getElementById("report-export-actions");
  const printButton = document.getElementById("print-local-report");
  const downloadButton = document.getElementById("download-local-report");
  if (!panel || !generateButton || !status || !output ||
      !exportActions || !printButton || !downloadButton) return;

  const generator = window.BOFReportGenerator;
  if (!generator || typeof generator.generateReport !== "function") {
    panel.hidden = true;
    return;
  }

  let active = null;
  let activeConfirmation = null;
  let notes = [];
  let currentReport = null;
  let generatedAt = null;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function showStatus(text) {
    status.textContent = text;
    status.hidden = false;
  }

  function clearReport() {
    output.replaceChildren();
    status.textContent = "";
    status.hidden = true;
    currentReport = null;
    generatedAt = null;
    exportActions.hidden = true;
  }

  function reset() {
    active = null;
    activeConfirmation = null;
    notes = [];
    generateButton.disabled = true;
    panel.hidden = true;
    clearReport();
  }

  function sameCandidateReference(candidate, expected) {
    if (!candidate || !expected) return false;
    const fields = [
      "request_id", "candidate_id", "source_class", "source_provider",
      "source_url", "display_name", "location_label", "retrieval_status",
      "candidate_state"
    ];
    if (fields.some((field) => candidate[field] !== expected[field])) return false;
    return Array.isArray(candidate.supporting_signals) &&
      Array.isArray(expected.supporting_signals) &&
      JSON.stringify(candidate.supporting_signals) === JSON.stringify(expected.supporting_signals);
  }

  function matchesActiveConfirmation(review) {
    if (!activeConfirmation || !review || !review.candidate) return false;
    return review.request_id === activeConfirmation.request_id &&
      review.candidate_id === activeConfirmation.candidate_id &&
      review.identity_confirmation_id === activeConfirmation.identity_confirmation_id &&
      sameCandidateReference(review.candidate, activeConfirmation.candidate);
  }

  function noteBelongsToActiveConfirmation(note) {
    return Boolean(note && activeConfirmation &&
      note.request_id === activeConfirmation.request_id &&
      note.candidate_id === activeConfirmation.candidate_id &&
      note.identity_confirmation_id === activeConfirmation.identity_confirmation_id);
  }

  function renderEvidence(record) {
    const item = element("li", "report-evidence-item");
    const label = element("strong", "", record.classification);
    const claim = element("p", "", record.claim);
    item.append(label, claim);
    if (record.assertion_basis === "visitor_direct_observation") {
      item.append(element("p", "report-evidence-note", "The visitor says they personally observed this. BOF did not inspect the source."));
    } else if (record.classification === "INFERRED") {
      item.append(element("p", "report-evidence-note", "Inference, not a directly observed fact."));
    }
    if (record.finding_label) {
      item.append(element("p", "report-evidence-note", "Reviewer grouping label: " + record.finding_label));
    }
    if (record.context) item.append(element("p", "report-evidence-note", record.context));
    if (record.supporting_evidence_ids && record.supporting_evidence_ids.length) {
      item.append(element("p", "report-evidence-note", "Supporting evidence: " + record.supporting_evidence_ids.join(", ")));
    }
    if (record.source_url) {
      try {
        const url = new URL(record.source_url);
        if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
          item.append(element("p", "report-evidence-note",
            "Evidence source reference (visitor-entered; not independently checked):"));
          const link = element("a", "report-source-link", url.href);
          link.href = url.href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          item.append(link);
        }
      } catch {
        item.append(element("p", "report-evidence-note", "The supplied source reference could not be displayed as a link."));
      }
    }
    return item;
  }

  function renderFinding(finding, index) {
    const card = element("article", "report-finding");
    const title = finding.category_title || "Unclassified evidence";
    card.append(element("p", "step-label", "FINDING " + (index + 1)));
    card.append(element("h4", "", title));
    card.append(element("p", "report-assessment", "Assessment: " + String(finding.assessment || "unclassified").replace(/_/g, " ")));
    card.append(element("p", "report-confidence", "Evidence confidence: " + finding.confidence.label));
    card.append(element("p", "report-explanation", finding.confidence.explanation));
    if (finding.statement) card.append(element("p", "report-statement", finding.statement));

    const evidenceHeading = element("h5", "", "Supporting evidence");
    const evidenceList = element("ul", "report-evidence-list");
    for (const record of finding.evidence) evidenceList.append(renderEvidence(record));
    card.append(evidenceHeading, evidenceList);

    if (finding.recommendation) {
      const recommendation = element("section", "report-recommendation");
      recommendation.append(element("h5", "", finding.recommendation.title));
      recommendation.append(element("p", "report-action", finding.recommendation.action));
      recommendation.append(element("p", "report-explanation", finding.recommendation.rationale));
      if (finding.recommendation.evidence_ids && finding.recommendation.evidence_ids.length) {
        recommendation.append(element("p", "report-caveat",
          "Recommendation evidence IDs: " + finding.recommendation.evidence_ids.join(", ")));
      }
      if (finding.recommendation.supporting_evidence_ids && finding.recommendation.supporting_evidence_ids.length) {
        recommendation.append(element("p", "report-caveat",
          "Linked supporting evidence IDs: " + finding.recommendation.supporting_evidence_ids.join(", ")));
      }
      const steps = element("ol", "report-steps");
      for (const step of finding.recommendation.steps) steps.append(element("li", "", step));
      recommendation.append(steps);
      recommendation.append(element("p", "report-caveat", "Risk and limitation: " + finding.recommendation.risk_and_caveat));
      recommendation.append(element("p", "report-caveat", finding.recommendation.measurement_guidance));
      recommendation.append(element("p", "report-caveat", "Impact estimate: not estimated. Effort estimate: not estimated."));
      card.append(recommendation);
    }
    return card;
  }

  function renderReport(report) {
    output.replaceChildren();
    currentReport = report;
    generatedAt = new Date().toISOString();
    const heading = element("h4", "report-output-title", "Evidence review for " +
      ((report.subject && report.subject.display_name) || "the selected candidate"));
    output.append(heading);
    output.append(element("p", "report-disclaimer",
      "LOCAL MANUAL REVIEW · VISITOR-ENTERED EVIDENCE · NOT INDEPENDENTLY VERIFIED"));
    output.append(element("p", "report-intro",
      "This report organises " + notes.length + " visitor-entered evidence note(s). The category and assessment labels are reviewer annotations. BOF did not inspect any linked source."));

    const candidateReference = report.subject && report.subject.candidate_reference;
    if (candidateReference) {
      const subject = element("section", "report-subject-reference");
      subject.append(element("h5", "", "Selected candidate reference"));
      subject.append(element("p", "", "Recorded source class: " + candidateReference.source_class +
        " · source provider: " + candidateReference.source_provider));
      subject.append(element("p", "", "Candidate source reference; not independently inspected or verified by BOF."));
      const candidateSource = element("a", "report-source-link", candidateReference.source_url);
      candidateSource.href = candidateReference.source_url;
      candidateSource.target = "_blank";
      candidateSource.rel = "noopener noreferrer";
      subject.append(candidateSource);
      if (report.subject.location_label) {
        subject.append(element("p", "", "Recorded location: " + report.subject.location_label));
      }
      output.append(subject);
    }

    const coverage = element("section", "report-coverage");
    coverage.append(element("h5", "", "Review coverage"));
    coverage.append(element("p", "", "Automated business discovery: not attempted."));
    coverage.append(element("p", "", "Public-page retrieval and independent source checks: not attempted."));
    coverage.append(element("p", "", "All evidence and recommendations are limited to the notes recorded in this browser session."));
    output.append(coverage);

    const categories = element("section", "report-category-summary");
    categories.append(element("h5", "", "Opportunity categories"));
    const categoryList = element("ul", "");
    for (const item of report.opportunity_categories) {
      if (item.finding_count > 0) {
        categoryList.append(element("li", "", item.title + ": " + item.finding_count + " finding(s)"));
      }
    }
    if (!categoryList.children.length) categoryList.append(element("li", "", "No evidence has been assigned to an opportunity category."));
    categories.append(categoryList);
    output.append(categories);

    const findingsHeading = element("h5", "report-findings-heading", "Findings and supporting evidence");
    output.append(findingsHeading);
    const findings = element("div", "report-findings");
    report.findings.forEach((finding, index) => findings.append(renderFinding(finding, index)));
    output.append(findings);

    const limitations = element("section", "report-limitations");
    limitations.append(element("h5", "", "Interpretation and limitations"));
    const list = element("ul", "");
    for (const item of report.limitations) list.append(element("li", "", item));
    limitations.append(list);
    output.append(limitations);
    showStatus("Local report generated in this browser session. No information was transmitted or saved.");
    exportActions.hidden = false;
  }

 
  function safeFilePart(value) {
    const safe = String(value || "business")
      .toLowerCase()
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return safe || "business";
  }

  function reportExportEnvelope() {
    if (!currentReport || !active) return null;
    return {
      export_format: "swayphics-bof-report",
      export_version: "1.2.0",
      exported_at: new Date().toISOString(),
      report_generated_at: generatedAt,
      subject: currentReport.subject,
      report: currentReport,
      export_notice: [
        "This report contains visitor-entered information.",
        "The candidate source reference is recorded metadata and has not been independently inspected or verified by BOF.",
        "Evidence source URLs were entered by the visitor and are separate from the candidate source reference.",
        "The business selection and evidence have not been independently verified by BOF.",
        "BOF did not search for, fetch or inspect the source URLs.",
        "Exporting this file saves a copy to the visitor's device; it does not transmit the report to Swayphics."
      ]
    };
  }

  function downloadJson() {
    const envelope = reportExportEnvelope();
    if (!envelope) {
      showStatus("Generate a report before downloading an export.");
      return;
    }
    const datePart = new Date().toISOString().slice(0, 10);
    const filename = "swayphics-bof-" +
      safeFilePart(active.candidate && active.candidate.display_name) +
      "-" + datePart + ".json";
    const blob = new Blob([JSON.stringify(envelope, null, 2)], {
      type: "application/json;charset=utf-8"
    });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.rel = "noopener";
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    showStatus("Structured JSON report downloaded to your device. No report data was transmitted.");
  }

  function printReport() {
    if (!currentReport) {
      showStatus("Generate a report before printing or saving as PDF.");
      return;
    }
    window.print();
  }

  window.addEventListener("bof:candidate-decision", (event) => {
    const detail = event && event.detail;
    if (!detail || detail.decision !== "confirm" || !detail.requestId ||
        !detail.candidateId || !detail.identityConfirmationId ||
        !detail.candidate || detail.candidate.candidate_state !== "confirmed_by_user" ||
        detail.candidate.request_id !== detail.requestId ||
        detail.candidate.candidate_id !== detail.candidateId) {
      reset();
      return;
    }
    activeConfirmation = {
      request_id: detail.requestId,
      candidate_id: detail.candidateId,
      identity_confirmation_id: detail.identityConfirmationId,
      candidate: detail.candidate
    };
    active = activeConfirmation;
    notes = [];
    generateButton.disabled = true;
    clearReport();
    panel.hidden = true;
  });

  window.addEventListener("bof:manual-evidence-updated", (event) => {
    const detail = event && event.detail;
    if (!detail || !detail.active || !Array.isArray(detail.notes) ||
        !matchesActiveConfirmation(detail.active) ||
        !detail.notes.every(noteBelongsToActiveConfirmation)) {
      // Ignore out-of-scope or delayed updates. A stale event must not replace
      // the currently confirmed review (or revive a review that was reset).
      return;
    }
    active = activeConfirmation;
    notes = detail.notes.slice();
    panel.hidden = notes.length === 0;
    clearReport();
    generateButton.disabled = notes.length === 0;
  });

  window.addEventListener("bof:manual-evidence-reset", reset);
  window.addEventListener("bof:local-review-reset", reset);
  window.addEventListener("pagehide", reset);

  printButton.addEventListener("click", printReport);
  downloadButton.addEventListener("click", downloadJson);

  generateButton.addEventListener("click", () => {
    if (!active || !Array.isArray(notes) || notes.length === 0) {
      showStatus("Add at least one evidence note after confirming a candidate.");
      return;
    }
    const evidence = notes.map((note) => ({
      request_id: note.request_id,
      candidate_id: note.candidate_id,
      identity_confirmation_id: note.identity_confirmation_id,
      evidence_id: note.evidence_id,
      claim: note.claim,
      source_url: note.source_url,
      classification: note.classification,
      assertion_basis: note.assertion_basis,
      supporting_evidence_ids: note.supporting_evidence_ids.slice(),
      category: note.category,
      assessment: note.assessment,
      finding_id: note.finding_id,
      finding_label: note.finding_label,
      context: note.context,
      provenance: note.provenance,
      independently_verified: false
    }));
    const session = {
      mode: "local_manual_review",
      request_id: active.request_id,
      confirmation: {
        state: "confirmed_by_user",
        request_id: active.request_id,
        decision: "confirm",
        candidate_id: active.candidate_id,
        identity_confirmation_id: active.identity_confirmation_id
      },
      candidate: active.candidate,
      provider_execution_enabled: false,
      retrieval_execution_enabled: false,
      evidence,
      coverage: [
        { state: "not_attempted", source_id: "automated_discovery" },
        { state: "not_attempted", source_id: "public_page_retrieval" }
      ]
    };
    const result = generator.generateReport(session);
    if (!result || !result.ok) {
      output.replaceChildren();
      showStatus((result && result.reason) || "The report could not be generated. Review the evidence annotations and references.");
      return;
    }
    renderReport(result.report);
  });
})();
