(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const status = byId("status");
  const loginPanel = byId("login-panel");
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

  function showLogin() {
    loginPanel.classList.remove("hidden");
    workspace.classList.add("hidden");
    logoutButton.classList.add("hidden");
    assessments = [];
    selectedId = "";
    recordList.replaceChildren();
    detail.replaceChildren();
  }

  function showWorkspace() {
    loginPanel.classList.add("hidden");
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
        renderReadOnlySection("Evidence history", evidenceResult.evidence),
        renderReadOnlySection("Consent withdrawals", evidenceResult.withdrawals),
        renderReadOnlySection("Retention-hold events", evidenceResult.retentionEvents),
        privacyWorkflow(base, privacyResult.requests),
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
      await api("/api/admin/session/login", {
        method: "POST",
        body: { email, password }
      });
      loginForm.reset();
      await checkSession();
    } catch (error) {
      setStatus(error.message, "error");
    } finally {
      loginSubmit.disabled = false;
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
      const session = await api("/api/admin/session");
      if (!session || session.authenticated !== true || !session.user) {
        throw new Error("The BFF did not confirm an administrator session.");
      }
      setStatus("Signed in as " + (session.user.email || "verified administrator") + ".", "success");
      showWorkspace();
      await loadAssessments();
    } catch (error) {
      if (!workspace.classList.contains("hidden") || !loginPanel.classList.contains("hidden")) {
        showLogin();
      } else {
        showLogin();
      }
      if (error.message.includes("503") || error.message.toLowerCase().includes("temporarily unavailable")) {
        setStatus(error.message + " The pilot will not fall back to browser-stored tokens.", "error");
      } else {
        setStatus("Sign in with an authorised Swayphics administrator account to continue.", "info");
      }
    }
  }

  checkSession();
})();
