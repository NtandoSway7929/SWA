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

  async function loadDetail(id) {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) {
      setStatus("The selected assessment identifier is invalid.", "error");
      return;
    }
    selectedId = id;
    renderList();
    detail.replaceChildren(textElement("p", "Loading assessment details…"));
    try {
      const result = await api("/api/admin/bof/assessments/" + encodeURIComponent(id));
      const assessment = result && result.assessment;
      if (!assessment || assessment.id !== id) throw new Error("The BFF returned an unexpected assessment record.");
      const pre = textElement("pre", JSON.stringify(assessment, null, 2));
      detail.replaceChildren(
        textElement("h3", recordSummary(assessment).business),
        textElement("p", "Read-only detail response from the fixed BFF assessment endpoint.", "meta"),
        pre
      );
      setStatus("Assessment details loaded. Records are displayed read-only in this pilot.", "success");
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
