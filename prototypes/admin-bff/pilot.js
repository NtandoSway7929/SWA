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
        renderReadOnlySection("Privacy requests", privacyResult.requests),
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
