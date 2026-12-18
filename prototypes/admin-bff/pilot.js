(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const status = byId("status");
  const loginPanel = byId("login-panel");
  const mfaPanel = byId("mfa-panel");
  const mfaForm = byId("mfa-form");
  const mfaSubmit = byId("mfa-verify");
  const mfaCode = byId("mfa-code");
  const mfaQrWrap = byId("mfa-qr-wrap");
  const mfaQr = byId("mfa-qr");
  const mfaSecretWrap = byId("mfa-secret-wrap");
  const mfaSecret = byId("mfa-secret");
  const mfaDescription = byId("mfa-description");
  const mfaCancel = byId("mfa-cancel");
  const workspace = byId("workspace");
  const loginForm = byId("login-form");
  const loginSubmit = byId("login-submit");
  const logoutButton = byId("logout");
  const refreshButton = byId("refresh");
  const searchInput = byId("search");
  const recordList = byId("record-list");
  const detail = byId("detail");

  let assessments = [];
  let selectedId = "";

  function setStatus(message, state = "info") {
    status.textContent = message;
    status.dataset.state = state;
    status.hidden = !message;
  }

  function clearMfaPresentation() {
    mfaForm.reset();
    mfaQr.removeAttribute("src");
    mfaQrWrap.classList.add("hidden");
    mfaSecret.textContent = "";
    mfaSecretWrap.classList.add("hidden");
  }

  function showLogin() {
    loginPanel.classList.remove("hidden");
    mfaPanel.classList.add("hidden");
    workspace.classList.add("hidden");
    logoutButton.classList.add("hidden");
    clearMfaPresentation();
    assessments = [];
    selectedId = "";
    recordList.replaceChildren();
    detail.replaceChildren();
  }

  function showMfa(challenge) {
    loginPanel.classList.add("hidden");
    workspace.classList.add("hidden");
    logoutButton.classList.add("hidden");
    mfaPanel.classList.remove("hidden");
    mfaCode.value = "";

    const enrolling = challenge.mode === "enroll";
    byId("mfa-heading").textContent = enrolling
      ? "Set up your authenticator"
      : "Verify your administrator sign-in";
    mfaDescription.textContent = enrolling
      ? "Scan the QR code with an authenticator app. You can also enter the setup key manually. Then enter the current six- to eight-digit code to finish enrollment."
      : "Enter the current code from your registered authenticator app to finish signing in.";

    clearMfaQr();
    if (enrolling && typeof challenge.qrCode === "string" && challenge.qrCode) {
      if (/^data:image\//i.test(challenge.qrCode)) {
        mfaQr.src = challenge.qrCode;
      } else if (/^\s*<svg[\s>]/i.test(challenge.qrCode)) {
        mfaQr.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(challenge.qrCode);
      }
      if (mfaQr.hasAttribute("src")) mfaQrWrap.classList.remove("hidden");
    }
    if (enrolling && typeof challenge.secret === "string" && challenge.secret) {
      mfaSecret.textContent = challenge.secret;
      mfaSecretWrap.classList.remove("hidden");
    }
    mfaSubmit.disabled = false;
    mfaSubmit.textContent = "Verify code";
  }

  function clearMfaQr() {
    mfaQr.removeAttribute("src");
    mfaQrWrap.classList.add("hidden");
    mfaSecret.textContent = "";
    mfaSecretWrap.classList.add("hidden");
  }

  function showWorkspace() {
    loginPanel.classList.add("hidden");
    mfaPanel.classList.add("hidden");
    clearMfaPresentation();
    workspace.classList.remove("hidden");
    logoutButton.classList.remove("hidden");
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      method: options.method || "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: options.body === undefined ? { Accept: "application/json" } : {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (response.status === 401) {
      showLogin();
      throw new Error("Your BFF session is no longer valid. Please sign in again.");
    }
    if (!response.ok) {
      throw new Error(data && typeof data.error === "string"
        ? data.error
        : "The BFF request failed (" + response.status + ").");
    }
    return data;
  }

  function textElement(tag, text, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text == null ? "" : String(text);
    return node;
  }

  function recordSummary(item) {
    const report = item.report && typeof item.report === "object" ? item.report : {};
    const business = item.business_name || report.business_name || "Business name not supplied";
    const industry = item.industry || (report.industry && report.industry.label) || "Industry not supplied";
    return { business, industry, status: item.status || "Status not recorded" };
  }

  function renderList() {
    const query = searchInput.value.trim().toLowerCase();
    const filtered = assessments.filter((item) => {
      const summary = recordSummary(item);
      return [summary.business, summary.industry, summary.status]
        .some((value) => String(value).toLowerCase().includes(query));
    });

    recordList.replaceChildren();
    if (!filtered.length) {
      recordList.appendChild(textElement("p",
        assessments.length ? "No assessments match this search." : "No submitted assessments were returned."));
      return;
    }

    for (const item of filtered) {
      const summary = recordSummary(item);
      const button = textElement("button", "", "record");
      button.type = "button";
      button.setAttribute("aria-pressed", String(item.id === selectedId));
      button.append(
        textElement("strong", summary.business),
        textElement("span", summary.industry + " · " + summary.status)
      );
      button.addEventListener("click", () => loadDetail(item.id));
      recordList.appendChild(button);
    }
  }

  function renderReadOnlySection(title, value, emptyMessage) {
    const section = document.createElement("section");
    section.appendChild(textElement("h3", title));
    if (value === null || value === undefined ||
        (Array.isArray(value) && value.length === 0)) {
      section.appendChild(textElement("p", emptyMessage || "No records returned.", "meta"));
      return section;
    }
    const pre = textElement("pre", JSON.stringify(value, null, 2));
    section.appendChild(pre);
    return section;
  }

  function formField(labelText, control) {
    const wrapper = document.createElement("label");
    wrapper.appendChild(textElement("span", labelText));
    wrapper.appendChild(control);
    return wrapper;
  }

  function selectControl(options) {
    const control = document.createElement("select");
    for (const option of options) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      control.appendChild(item);
    }
    return control;
  }

  function textControl(maxLength, required = false) {
    const control = document.createElement("textarea");
    control.maxLength = maxLength;
    control.required = required;
    control.rows = 3;
    return control;
  }

  function manualEvidenceWorkflow(base, assessment, evidenceResult) {
    const section = document.createElement("section");
    section.appendChild(textElement("h3", "Manual public-presence evidence"));
    const profile = assessment.business_profile && typeof assessment.business_profile === "object"
      ? assessment.business_profile : {};
    const presence = profile.public_presence && typeof profile.public_presence === "object"
      ? profile.public_presence : {};
    const consentVersion = "bof-public-presence-manual-v2";
    const hasConsent = presence.inspection_consent === true &&
      presence.inspection_consent_version === consentVersion;
    const withdrawals = evidenceResult.withdrawals;

    section.appendChild(textElement("p",
      "Only review public pages directly in a dedicated browser profile. Do not use search, crawling, scraping or AI services for this workflow. Do not record private information or third-party personal data.", "meta"));

    const supplied = [
      ["Business website", presence.website_url],
      ["Google Business Profile", presence.google_business_profile_url],
      ...(Array.isArray(presence.social_profile_urls)
        ? presence.social_profile_urls.map((entry) => ["Social profile", entry && entry.url])
        : [])
    ].filter((entry) => typeof entry[1] === "string" && entry[1]);
    if (supplied.length) {
      const list = document.createElement("ul");
      for (const [label, url] of supplied) {
        list.appendChild(textElement("li", label + ": " + url));
      }
      section.appendChild(list);
    } else {
      section.appendChild(textElement("p", "No public links were supplied. This pilot does not search for missing links.", "meta"));
    }

    if (withdrawals.length) {
      section.appendChild(textElement("p",
        "A verified consent withdrawal is recorded. New manual review is disabled. Historical evidence remains visible for authorised audit and privacy handling.", "meta"));
      return section;
    }
    if (!hasConsent) {
      section.appendChild(textElement("p",
        "No current consent for this manual review is recorded. Evidence capture and withdrawal controls are disabled. Earlier automated-provider consent does not authorise this workflow.", "meta"));
      return section;
    }

    section.appendChild(textElement("p",
      "Current manual-review consent is recorded for this assessment. Evidence is append-only; corrections create a new record linked to the earlier entry.", "meta"));

    const form = document.createElement("form");
    const sourceType = selectControl([
      { value: "website", label: "Business website" },
      { value: "google_business_profile", label: "Google Business Profile" },
      { value: "social_profile", label: "Social profile" }
    ]);
    const platform = selectControl([]);
    const platformOptions = {
      website: [{ value: "website", label: "Website" }],
      google_business_profile: [{ value: "google_maps", label: "Google Maps" }],
      social_profile: [
        { value: "instagram", label: "Instagram" },
        { value: "facebook", label: "Facebook" },
        { value: "tiktok", label: "TikTok" },
        { value: "linkedin", label: "LinkedIn" }
      ]
    };
    function refreshPlatforms() {
      platform.replaceChildren();
      for (const option of platformOptions[sourceType.value]) {
        const item = document.createElement("option");
        item.value = option.value;
        item.textContent = option.label;
        platform.appendChild(item);
      }
    }
    sourceType.addEventListener("change", refreshPlatforms);
    refreshPlatforms();

    const sourceStatus = selectControl([
      { value: "observed", label: "Observed" },
      { value: "needs_admin_review", label: "Needs administrator review" },
      { value: "unavailable", label: "Unavailable" },
      { value: "not_supplied", label: "Not supplied" }
    ]);
    const sourceUrl = document.createElement("input");
    sourceUrl.type = "url";
    sourceUrl.maxLength = 2048;
    sourceUrl.placeholder = "https://";
    const sourceTitle = document.createElement("input");
    sourceTitle.type = "text";
    sourceTitle.maxLength = 250;
    const evidenceNotes = textControl(1000, true);
    const identityStatus = selectControl([
      { value: "not_checked", label: "Not checked" },
      { value: "confirmed", label: "Confirmed" },
      { value: "ambiguous", label: "Ambiguous" },
      { value: "rejected", label: "Rejected" }
    ]);
    const identityBasis = textControl(2500);
    const observationKeys = [
      ["business_name_visible", "Business name visible"],
      ["location_visible", "Location visible"],
      ["services_visible", "Services or products visible"],
      ["pricing_visible", "Pricing visible"],
      ["contact_route_visible", "Contact route visible"],
      ["booking_route_visible", "Booking or ordering route visible"]
    ];
    const observationControls = observationKeys.map(([key, label]) => {
      const wrapper = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      wrapper.append(checkbox, document.createTextNode(" " + label));
      return { key, checkbox, wrapper };
    });
    const correctionId = document.createElement("input");
    correctionId.type = "text";
    correctionId.maxLength = 36;
    correctionId.placeholder = "Earlier evidence UUID (optional)";
    const correctionReason = textControl(500);
    const observationField = document.createElement("fieldset");
    observationField.appendChild(textElement("legend", "Administrator observations"));
    for (const item of observationControls) observationField.appendChild(item.wrapper);
    sourceUrl.required = true;

    form.append(
      formField("Source type", sourceType),
      formField("Platform", platform),
      formField("Source status", sourceStatus),
      formField("Public page URL (required unless Not supplied)", sourceUrl),
      formField("Page title (optional)", sourceTitle),
      formField("Identity match status", identityStatus),
      formField("Identity match basis (one reason per line)", identityBasis),
      observationField,
      formField("Evidence notes (required)", evidenceNotes),
      formField("Correction: superseded evidence UUID (optional)", correctionId),
      formField("Correction reason (required when correcting)", correctionReason)
    );

    const submit = textElement("button", "Save manual evidence");
    submit.type = "submit";
    form.appendChild(submit);
    sourceStatus.addEventListener("change", () => {
      const notSupplied = sourceStatus.value === "not_supplied";
      sourceUrl.disabled = notSupplied;
      sourceUrl.required = !notSupplied;
      if (notSupplied) sourceUrl.value = "";
      if (notSupplied) identityStatus.value = "not_checked";
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      submit.disabled = true;
      const observations = {};
      for (const item of observationControls) observations[item.key] = item.checkbox.checked;
      const correction = correctionId.value.trim();
      const basisEntries = identityBasis.value.split("\n").map((value) => value.trim()).filter(Boolean);
      if (basisEntries.length > 10 || basisEntries.some((value) => value.length > 250)) {
        setStatus("Enter no more than 10 identity-match reasons, each up to 250 characters.", "error");
        submit.disabled = false;
        return;
      }
      if (correction && correctionReason.value.trim().length < 20) {
        setStatus("A correction reason of at least 20 characters is required when superseding evidence.", "error");
        submit.disabled = false;
        return;
      }
      const payload = {
        sourceType: sourceType.value,
        platform: platform.value,
        sourceStatus: sourceStatus.value,
        sourceUrl: sourceStatus.value === "not_supplied" ? null : sourceUrl.value.trim(),
        sourceTitle: sourceTitle.value.trim() || null,
        observations,
        evidenceNotes: evidenceNotes.value.trim(),
        identityMatchStatus: identityStatus.value,
        identityMatchBasis: identityBasis.value.split("\n").map((value) => value.trim()).filter(Boolean),
        supersedesEvidenceId: correction || null,
        correctionReason: correction ? correctionReason.value.trim() : null
      };
      try {
        await api(base + "/evidence", { method: "POST", body: payload });
        setStatus("Manual evidence saved. The record is append-only.", "success");
        await loadDetail(selectedId);
      } catch (error) {
        setStatus(error.message, "error");
      } finally {
        submit.disabled = false;
      }
    });
    section.appendChild(form);

    const withdrawalForm = document.createElement("form");
    withdrawalForm.appendChild(textElement("h4", "Record verified consent withdrawal"));
    withdrawalForm.appendChild(textElement("p",
      "This permanently disables further manual review for this assessment. It does not delete historical evidence or the assessment. Verify the requester’s identity and authority first.", "meta"));
    const channel = selectControl([
      { value: "email", label: "Email" },
      { value: "whatsapp", label: "WhatsApp" },
      { value: "phone", label: "Phone" },
      { value: "in_person", label: "In person" },
      { value: "other", label: "Other" }
    ]);
    const verificationMethod = selectControl([
      { value: "reply_to_assessment_email", label: "Reply to assessment email" },
      { value: "callback_to_assessment_number", label: "Callback to assessment number" },
      { value: "verified_existing_client_channel", label: "Verified existing client channel" },
      { value: "other", label: "Other documented method" }
    ]);
    const reference = document.createElement("input");
    reference.type = "text";
    reference.maxLength = 120;
    const verified = document.createElement("input");
    verified.type = "checkbox";
    verified.required = true;
    const confirmLabel = document.createElement("label");
    confirmLabel.append(verified, document.createTextNode(" I confirm the requester’s identity and authority have been verified."));
    withdrawalForm.append(
      formField("Request channel", channel),
      formField("Verification method", verificationMethod),
      formField("Internal reference (optional)", reference),
      confirmLabel
    );
    const withdrawalSubmit = textElement("button", "Record withdrawal and disable review");
    withdrawalSubmit.type = "submit";
    withdrawalForm.appendChild(withdrawalSubmit);
    withdrawalForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      withdrawalSubmit.disabled = true;
      try {
        await api(base + "/evidence-withdrawals", {
          method: "POST",
          body: {
            requestChannel: channel.value,
            verificationMethod: verificationMethod.value,
            requestReference: reference.value.trim() || null,
            identityVerified: verified.checked
          }
        });
        setStatus("Consent withdrawal recorded. Further manual review is disabled.", "success");
        await loadDetail(selectedId);
      } catch (error) {
        setStatus(error.message, "error");
      } finally {
        withdrawalSubmit.disabled = false;
      }
    });
    section.appendChild(withdrawalForm);
    return section;
  }

  function evidenceHistoryWorkflow(base, rows) {
    const section = document.createElement("section");
    section.appendChild(textElement("h3", "Evidence history and retention"));
    if (!rows.length) {
      section.appendChild(textElement("p", "No manual evidence records have been saved.", "meta"));
      return section;
    }
    for (const evidence of rows) {
      const card = document.createElement("article");
      card.append(
        textElement("h4", evidence.source_title || evidence.platform || "Evidence record"),
        textElement("p", "Source: " + (evidence.source_type || "not recorded") +
          " · Status: " + (evidence.source_status || "not recorded") +
          " · Identity match: " + (evidence.identity_match_status || "not checked"), "meta")
      );
      if (evidence.source_url) card.appendChild(textElement("p", "Reviewed public URL: " + evidence.source_url));
      if (evidence.evidence_notes) card.appendChild(textElement("p", evidence.evidence_notes));
      if (evidence.correction_reason) card.appendChild(textElement("p", "Correction reason: " + evidence.correction_reason, "meta"));
      if (evidence.expires_at) card.appendChild(textElement("p", "Scheduled expiry: " + evidence.expires_at, "meta"));

      const holdTime = evidence.retention_hold_until ? new Date(evidence.retention_hold_until).getTime() : 0;
      const hasHold = Boolean(evidence.retention_hold_until);
      const activeHold = hasHold && holdTime > Date.now();
      card.appendChild(textElement("p", activeHold
        ? "Retention hold active until " + evidence.retention_hold_until
        : hasHold ? "Previously recorded retention hold has expired: " + evidence.retention_hold_until
          : "No retention hold is recorded.", "meta"));
      if (evidence.retention_hold_reason) {
        card.appendChild(textElement("p", "Hold reason: " + evidence.retention_hold_reason, "meta"));
      }

      if (activeHold) {
        const releaseForm = document.createElement("form");
        const releaseReason = textControl(500, true);
        releaseReason.minLength = 20;
        releaseForm.appendChild(formField("Reason for releasing this hold (20–500 characters)", releaseReason));
        const releaseButton = textElement("button", "Release retention hold");
        releaseButton.type = "submit";
        releaseForm.appendChild(releaseButton);
        releaseForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          releaseButton.disabled = true;
          try {
            await api(base + "/evidence-retention-hold", {
              method: "POST",
              body: { evidenceId: evidence.id, action: "release", reason: releaseReason.value.trim() }
            });
            setStatus("Retention hold release recorded in the audit ledger.", "success");
            await loadDetail(selectedId);
          } catch (error) {
            setStatus(error.message, "error");
          } finally {
            releaseButton.disabled = false;
          }
        });
        card.appendChild(releaseForm);
      } else {
        const holdForm = document.createElement("form");
        const holdUntil = document.createElement("input");
        holdUntil.type = "datetime-local";
        holdUntil.required = true;
        const holdReason = textControl(500, true);
        holdReason.minLength = 20;
        holdForm.append(
          formField("Hold until (future date and time)", holdUntil),
          formField("Reason for retention hold (20–500 characters)", holdReason)
        );
        const holdButton = textElement("button", "Set retention hold");
        holdButton.type = "submit";
        holdForm.appendChild(holdButton);
        holdForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          const holdDate = new Date(holdUntil.value);
          if (!Number.isFinite(holdDate.getTime()) || holdDate.getTime() <= Date.now()) {
            setStatus("Choose a future retention-hold expiry.", "error");
            return;
          }
          holdButton.disabled = true;
          try {
            await api(base + "/evidence-retention-hold", {
              method: "POST",
              body: {
                evidenceId: evidence.id,
                action: "set",
                holdUntil: holdDate.toISOString(),
                reason: holdReason.value.trim()
              }
            });
            setStatus("Retention hold set and audit event recorded.", "success");
            await loadDetail(selectedId);
          } catch (error) {
            setStatus(error.message, "error");
          } finally {
            holdButton.disabled = false;
          }
        });
        card.appendChild(holdForm);
      }
      section.appendChild(card);
    }
    return section;
  }

  function conversionWorkflow(base, assessment) {
    const section = document.createElement("section");
    section.appendChild(textElement("h3", "Lead pipeline conversion"));
    if (assessment.lead_id) {
      section.appendChild(textElement("p", "This assessment is already linked to lead " + assessment.lead_id + ".", "meta"));
      return section;
    }
    if (assessment.contact_requested !== true) {
      section.appendChild(textElement("p",
        "No contact request was submitted. This assessment cannot be converted into a sales lead.", "meta"));
      return section;
    }
    section.appendChild(textElement("p",
      "Check for possible existing leads first. Linking preserves the existing lead. Creating a new lead requires explicit confirmation and review of every possible match.", "meta"));
    const status = textElement("p", "Check for possible existing leads before proceeding.", "meta");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const results = document.createElement("div");
    const previewButton = textElement("button", "Check for existing leads");
    previewButton.type = "button";
    previewButton.addEventListener("click", async () => {
      previewButton.disabled = true;
      try {
        const response = await api(base + "/convert", { method: "POST", body: { action: "preview" } });
        if (!response || !response.result) throw new Error("The conversion service returned an invalid preview.");
        renderConversionPreview(base, assessment, response.result, status, results);
      } catch (error) {
        status.textContent = error.message;
      } finally {
        previewButton.disabled = false;
      }
    });
    section.append(status, previewButton, results);
    return section;
  }

  function renderConversionPreview(base, assessment, result, status, results) {
    results.replaceChildren();
    if (!result || typeof result !== "object") {
      status.textContent = "The conversion service returned an unexpected response.";
      return;
    }
    if (result.status === "already_converted") {
      status.textContent = "This assessment is already linked to a lead.";
      return;
    }
    if (!["possible_matches", "ready_to_create", "review_required"].includes(result.status)) {
      status.textContent = result.message || "This assessment is not ready for lead conversion.";
      return;
    }
    const matches = Array.isArray(result.matches) ? result.matches : [];
    const reviewedIds = Array.isArray(result.match_ids) ? result.match_ids : [];
    if (matches.length) {
      status.textContent = matches.length + " possible existing lead match" +
        (matches.length === 1 ? " was found." : "es were found.") +
        " Review the details before choosing an action.";
    } else {
      status.textContent = "No possible existing lead matches were returned.";
    }
    for (const match of matches) {
      const card = document.createElement("article");
      card.append(
        textElement("h4", match.business_name || "Unnamed lead"),
        textElement("p", "Status: " + (match.status || "not recorded"), "meta")
      );
      for (const value of [
        match.contact_name,
        match.email,
        match.phone,
        match.source ? "Source: " + match.source : "",
        Array.isArray(match.matching_reasons) ? "Matched by: " + match.matching_reasons.join(", ") : ""
      ].filter(Boolean)) card.appendChild(textElement("p", value));
      const linkButton = textElement("button", "Link assessment to this lead");
      linkButton.type = "button";
      linkButton.addEventListener("click", async () => {
        if (!window.confirm("Link this assessment to " + (match.business_name || "the selected lead") +
          "? Existing lead details and status will remain unchanged.")) return;
        linkButton.disabled = true;
        try {
          await api(base + "/convert", {
            method: "POST",
            body: { action: "link_existing", existingLeadId: match.id }
          });
          setStatus("Assessment linked to the existing lead. Its details and status were preserved.", "success");
          await loadAssessments();
          await loadDetail(assessment.id);
        } catch (error) {
          status.textContent = error.message;
          linkButton.disabled = false;
        }
      });
      card.appendChild(linkButton);
      results.appendChild(card);
    }

    if (result.status === "review_required") {
      status.textContent = (result.message || "The possible matches changed.") +
        " Run the match check again before creating or linking a lead.";
      return;
    }

    const createForm = document.createElement("form");
    createForm.appendChild(textElement("h4", matches.length
      ? "Create a separate new lead"
      : "Create a new lead"));
    const report = assessment.report && typeof assessment.report === "object" ? assessment.report : {};
    const businessName = document.createElement("input");
    businessName.type = "text";
    businessName.maxLength = 150;
    businessName.required = true;
    businessName.value = String(report.business_name || assessment.business_name || "").trim();
    createForm.appendChild(formField("Verified business name for the new lead", businessName));
    createForm.appendChild(textElement("p",
      "A new lead starts as New. Creating it does not mark the respondent as contacted or add a contact timestamp.", "meta"));
    if (matches.length) {
      createForm.appendChild(textElement("p",
        "Possible matches were found. Only create a separate lead if you have reviewed every match and confirmed that it is not the same business.", "meta"));
    }
    const confirmation = document.createElement("input");
    confirmation.type = "checkbox";
    confirmation.required = true;
    const confirmLabel = document.createElement("label");
    confirmLabel.append(confirmation, document.createTextNode(" I have reviewed the matches and confirm that a separate new lead should be created."));
    createForm.appendChild(confirmLabel);
    const createButton = textElement("button", "Create and link new lead");
    createButton.type = "submit";
    createForm.appendChild(createButton);
    createForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!confirmation.checked) return;
      if (!window.confirm(matches.length
        ? "Create a separate new lead despite the possible matches shown?"
        : "Create a new lead with status New? No contact will be recorded.")) return;
      createButton.disabled = true;
      try {
        await api(base + "/convert", {
          method: "POST",
          body: {
            action: "create_new",
            businessNameOverride: businessName.value.trim(),
            confirmCreateNew: true,
            confirmedMatchIds: reviewedIds
          }
        });
        setStatus("New lead created and linked. No contact timestamp was added.", "success");
        await loadAssessments();
        await loadDetail(assessment.id);
      } catch (error) {
        status.textContent = error.message;
        createButton.disabled = false;
      }
    });
    results.appendChild(createForm);
  }

  function privacyWorkflow(base, requests) {
    const section = document.createElement("section");
    section.appendChild(textElement("h3", "Privacy request workflow"));
    section.appendChild(textElement("p",
      "Recording a request does not itself disclose, correct or delete information. Verify identity and authority before processing.", "meta"));

    const recordForm = document.createElement("form");
    recordForm.append(
      formField("Request type", selectControl([
        { value: "access", label: "Access" },
        { value: "correction", label: "Correction" },
        { value: "deletion", label: "Deletion" }
      ])),
      formField("Received through", selectControl([
        { value: "email", label: "Email" },
        { value: "whatsapp", label: "WhatsApp" },
        { value: "phone", label: "Phone" },
        { value: "in_person", label: "In person" },
        { value: "other", label: "Other" }
      ]))
    );
    const caseReference = document.createElement("input");
    caseReference.maxLength = 120;
    caseReference.type = "text";
    caseReference.autocomplete = "off";
    recordForm.appendChild(formField("Case reference (optional)", caseReference));
    const summary = textControl(1000);
    recordForm.appendChild(formField("Request summary (optional)", summary));
    const recordButton = textElement("button", "Record privacy request");
    recordButton.type = "submit";
    recordForm.appendChild(recordButton);
    recordForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      recordButton.disabled = true;
      try {
        await api(base + "/privacy-requests", {
          method: "POST",
          body: {
            requestType: recordForm.elements[0].value,
            requestChannel: recordForm.elements[1].value,
            caseReference: caseReference.value.trim() || null,
            requestSummary: summary.value.trim() || null
          }
        });
        setStatus("Privacy request recorded. Identity verification remains pending.", "success");
        await loadDetail(selectedId);
      } catch (error) {
        setStatus(error.message, "error");
      } finally {
        recordButton.disabled = false;
      }
    });
    section.appendChild(recordForm);

    if (!requests.length) {
      section.appendChild(textElement("p", "No privacy requests have been recorded.", "meta"));
      return section;
    }

    for (const request of requests) {
      const card = document.createElement("article");
      card.append(
        textElement("h4", (request.request_type || "Request") + " · " + (request.case_reference || "No case reference")),
        textElement("p", "Status: " + (request.status || "not recorded") +
          " · Identity verified: " + (request.identity_verified ? "Yes" : "No"), "meta"),
        textElement("p", request.request_summary || "No request summary recorded.")
      );

      if (!request.identity_verified && request.status !== "rejected") {
        const verifyForm = document.createElement("form");
        const method = selectControl([
          { value: "reply_to_assessment_email", label: "Reply to assessment email" },
          { value: "callback_to_assessment_number", label: "Callback to assessment number" },
          { value: "verified_existing_client_channel", label: "Verified existing client channel" },
          { value: "other", label: "Other verified method" }
        ]);
        const reason = textControl(500, true);
        reason.minLength = 20;
        verifyForm.append(
          formField("Verification method", method),
          formField("Verification note (20–500 characters)", reason)
        );
        const verifyButton = textElement("button", "Record identity verification");
        verifyButton.type = "submit";
        verifyForm.appendChild(verifyButton);
        verifyForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          verifyButton.disabled = true;
          try {
            await api("/api/admin/bof/privacy-requests/" + encodeURIComponent(request.id) + "/verify", {
              method: "POST",
              body: { verificationMethod: method.value, reason: reason.value.trim() }
            });
            setStatus("Identity verification recorded in the audit trail.", "success");
            await loadDetail(selectedId);
          } catch (error) {
            setStatus(error.message, "error");
          } finally {
            verifyButton.disabled = false;
          }
        });
        card.appendChild(verifyForm);
      }

      if (!["completed", "rejected"].includes(request.status)) {
        const allowedStatuses = request.identity_verified
          ? (request.status === "in_progress"
            ? [{ value: "completed", label: "Completed" }, { value: "rejected", label: "Rejected" }]
            : [{ value: "in_progress", label: "In progress" }, { value: "rejected", label: "Rejected" }])
          : [{ value: "rejected", label: "Rejected" }];
        const statusForm = document.createElement("form");
        const nextStatus = selectControl(allowedStatuses);
        const reason = textControl(500, true);
        reason.minLength = 20;
        statusForm.append(
          formField("New status", nextStatus),
          formField("Reason for status change (20–500 characters)", reason)
        );
        const statusButton = textElement("button", "Update request status");
        statusButton.type = "submit";
        statusForm.appendChild(statusButton);
        statusForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          statusButton.disabled = true;
          try {
            await api("/api/admin/bof/privacy-requests/" + encodeURIComponent(request.id), {
              method: "PATCH",
              body: { newStatus: nextStatus.value, reason: reason.value.trim() }
            });
            setStatus("Privacy request status and audit event updated.", "success");
            await loadDetail(selectedId);
          } catch (error) {
            setStatus(error.message, "error");
          } finally {
            statusButton.disabled = false;
          }
        });
        card.appendChild(statusForm);
      }
      section.appendChild(card);
    }
    return section;
  }

  async function loadDetail(id) {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) {
      setStatus("The selected assessment identifier is invalid.", "error");
      return;
    }
    selectedId = id;
    renderList();
    detail.replaceChildren(textElement("p", "Loading assessment and related records…"));
    const base = "/api/admin/bof/assessments/" + encodeURIComponent(id);
    try {
      const [detailResult, enquiryResult, evidenceResult, privacyResult] = await Promise.all([
        api(base),
        api(base + "/linked-enquiry"),
        api(base + "/evidence"),
        api(base + "/privacy-requests")
      ]);
      const assessment = detailResult && detailResult.assessment;
      if (!assessment || assessment.id !== id) throw new Error("The BFF returned an unexpected assessment record.");
      if (!enquiryResult || !Object.prototype.hasOwnProperty.call(enquiryResult, "enquiry") ||
          !evidenceResult || !Array.isArray(evidenceResult.evidence) ||
          !Array.isArray(evidenceResult.withdrawals) || !Array.isArray(evidenceResult.retentionEvents) ||
          !privacyResult || !Array.isArray(privacyResult.requests) || !Array.isArray(privacyResult.events)) {
        throw new Error("The BFF returned an unexpected related-record response.");
      }
      detail.replaceChildren(
        textElement("h3", recordSummary(assessment).business),
        textElement("p", "All information below is read-only. Record values are rendered as text.", "meta"),
        renderReadOnlySection("Assessment submission", assessment),
        renderReadOnlySection("Linked website enquiry", enquiryResult.enquiry, "No linked website enquiry."),
        manualEvidenceWorkflow(base, assessment, evidenceResult),
        evidenceHistoryWorkflow(base, evidenceResult.evidence),
        renderReadOnlySection("Consent withdrawals", evidenceResult.withdrawals),
        renderReadOnlySection("Retention-hold events", evidenceResult.retentionEvents),
        privacyWorkflow(base, privacyResult.requests),
        conversionWorkflow(base, assessment),
        renderReadOnlySection("Privacy audit events", privacyResult.events)
      );
      setStatus("Assessment, linked enquiry, evidence and privacy history loaded read-only through the BFF.", "success");
    } catch (error) {
      detail.replaceChildren(textElement("p", error.message));
      setStatus(error.message, "error");
    }
  }

  async function loadAssessments() {
    refreshButton.disabled = true;
    setStatus("Loading assessments through the BFF…");
    try {
      const result = await api("/api/admin/bof/assessments");
      if (!result || !Array.isArray(result.assessments)) {
        throw new Error("The BFF returned an invalid assessment list.");
      }
      assessments = result.assessments;
      selectedId = "";
      renderList();
      detail.replaceChildren(textElement("p", "Select an assessment to view its submitted details."));
      setStatus(assessments.length + " assessment record" +
        (assessments.length === 1 ? "" : "s") + " loaded through the BFF.", "success");
      showWorkspace();
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      refreshButton.disabled = false;
    }
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginSubmit.disabled = true;
    setStatus("Verifying administrator credentials…");
    try {
      const email = byId("email").value.trim();
      const password = byId("password").value;
      const result = await api("/api/admin/session/login", {
        method: "POST",
        body: { email, password }
      });
      loginForm.reset();

      if (result && result.mfaRequired === true) {
        showMfa(result);
        setStatus(
          result.mode === "enroll"
            ? "Password verified. Complete authenticator setup to continue."
            : "Password verified. Complete authenticator verification to continue.",
          "success"
        );
        mfaCode.focus();
        return;
      }
      await checkSession();
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      loginSubmit.disabled = false;
    }
  });

  mfaForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = String(mfaCode.value || "").trim();
    if (!/^[0-9]{6,8}$/.test(code)) {
      setStatus("Enter the current six- to eight-digit authenticator code.", "error");
      return;
    }

    mfaSubmit.disabled = true;
    mfaSubmit.textContent = "Verifying…";
    setStatus("Verifying your authenticator code…");
    try {
      await api("/api/admin/session/mfa/verify", {
        method: "POST",
        body: { code }
      });
      mfaForm.reset();
      setStatus("Authenticator verified. Checking the secure administrator session…", "success");
      await checkSession();
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      mfaSubmit.disabled = false;
      mfaSubmit.textContent = "Verify code";
    }
  });

  mfaCancel.addEventListener("click", async () => {
    mfaCancel.disabled = true;
    try {
      await api("/api/admin/session/mfa/cancel", { method: "POST", body: {} });
      showLogin();
      setStatus("The sign-in attempt was cancelled.", "info");
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      mfaCancel.disabled = false;
    }
  });

  logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    try {
      await api("/api/admin/session/logout", { method: "POST", body: {} });
      showLogin();
      setStatus("You have signed out.", "success");
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      logoutButton.disabled = false;
    }
  });

  refreshButton.addEventListener("click", loadAssessments);
  searchInput.addEventListener("input", renderList);

  async function checkSession() {
    setStatus("Checking the server-managed administrator session…");
    try {
      const pending = await api("/api/admin/session/mfa");
      if (pending && pending.mfaRequired === true) {
        showMfa(pending);
        setStatus(
          pending.mode === "enroll"
            ? "Finish setting up your authenticator to continue."
            : "Enter your authenticator code to finish signing in.",
          "info"
        );
        return;
      }

      const session = await api("/api/admin/session");
      if (!session || session.authenticated !== true || !session.user) {
        throw new Error("The BFF did not confirm an administrator session.");
      }
      setStatus("Signed in as " + (session.user.email || "verified administrator") + ".", "success");
      showWorkspace();
      await loadAssessments();
    } catch (error) {
      showLogin();
      if (error.message.includes("503") || error.message.toLowerCase().includes("temporarily unavailable")) {
        setStatus(error.message + " The pilot will not fall back to browser-stored tokens.", "error");
      } else {
        setStatus("Sign in with an authorised Swayphics administrator account to continue.", "info");
      }
    }
  }

  checkSession();
})();
