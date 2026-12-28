(function (window) {
  "use strict";

  if (window.swayphicsStandardLeadWhatsAppConsentLoaded) return;
  window.swayphicsStandardLeadWhatsAppConsentLoaded = true;

  const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  const SUPABASE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  const records = new Map();
  let loading = null;
  let observer = null;

  function authHeaders(extra) {
    const accessToken = localStorage.getItem("swayphics_admin_access_token");
    if (!accessToken) throw new Error("Your administrator session has expired. Sign in again.");
    return Object.assign({
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + accessToken,
      Accept: "application/json"
    }, extra || {});
  }

  async function request(path, options) {
    const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, Object.assign({
      method: "GET",
      headers: authHeaders()
    }, options || {}));
    const responseText = await response.text();
    let data = null;
    if (responseText) {
      try { data = JSON.parse(responseText); } catch (_) { data = responseText; }
    }
    if (!response.ok) {
      const detail = data && (data.message || data.details || data.hint);
      throw new Error(detail || (typeof data === "string" ? data : response.statusText));
    }
    return data;
  }

  function cardsRoot() {
    return document.getElementById("sway-workspace-main") ||
      document.getElementById("sway-admin-workspace");
  }

  function injectStyles() {
    if (document.getElementById("swayphics-standard-lead-whatsapp-consent-styles")) return;
    const style = document.createElement("style");
    style.id = "swayphics-standard-lead-whatsapp-consent-styles";
    style.textContent = [
      ".sway-lead-whatsapp-consent-action{display:block;width:100%;text-align:left;white-space:normal}",
      ".sway-lead-whatsapp-consent-action[disabled]{opacity:.65;cursor:not-allowed}",
      ".sway-lead-whatsapp-link[hidden]{display:none!important}",
      ".sway-lead-whatsapp-link[hidden]{display:none!important}",
      ".sway-lead-whatsapp-permission-note{display:block;margin:5px 8px;color:#68758a;font:500 10px/1.45 Montserrat,Arial,sans-serif}",
      ".sway-lead-whatsapp-guard[hidden],.sway-lead-whatsapp-consent-action[hidden]{display:none!important}"
    ].join("");
    document.head.appendChild(style);
  }

  async function loadRecords(force) {
    if (loading && !force) return loading;
    loading = request(
      "leads?select=id,business_name,contact_name,email,phone,email_consent_required,email_consent_status,email_consent_channel,whatsapp_contact_permission_status,whatsapp_contact_permission_source,whatsapp_contact_permission_evidence,whatsapp_contact_permission_recorded_at&email_consent_required=eq.true&limit=100"
    ).then(function (rows) {
      records.clear();
      (rows || []).forEach(function (row) { records.set(String(row.id), row); });
      annotateCards();
      return records;
    }).finally(function () {
      loading = null;
    });
    return loading;
  }

  function makeAction(container, id, type, label) {
    let button = container.querySelector('[data-sway-wa-consent-action="' + id + '"][data-sway-wa-consent-type="' + type + '"]');
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "sway-row-action sway-lead-whatsapp-consent-action";
      button.dataset.swayWaConsentAction = id;
      button.dataset.swayWaConsentType = type;
      if (type === "permission") {
        container.insertBefore(button, container.firstChild);
      } else {
        const permissionButton = container.querySelector('[data-sway-wa-consent-action="' + id + '"][data-sway-wa-consent-type="permission"]');
        container.insertBefore(button, permissionButton ? permissionButton.nextSibling : container.firstChild);
      }
    }
    if (button.textContent !== label) button.textContent = label;
    return button;
  }

  function removeActions(container, id, keepTypes) {
    container.querySelectorAll('[data-sway-wa-consent-action="' + id + '"]').forEach(function (button) {
      if (!keepTypes.includes(button.dataset.swayWaConsentType)) button.remove();
    });
  }

  function annotateCards() {
    const root = cardsRoot();
    if (!root || !records.size) return;
    injectStyles();

    records.forEach(function (lead, id) {
      const card = Array.from(root.querySelectorAll('[data-admin-table-row="leads"][data-admin-table-id]'))
        .find(function (candidate) { return String(candidate.dataset.adminTableId) === id; });
      if (!card) return;
      const menu = card.querySelector(".sway-lead-actions-dropdown");
      const cardActions = card.querySelector(".sway-lead-card-actions");
      if (!menu || !cardActions) return;

      const permission = lead.whatsapp_contact_permission_status || "unknown";
      const consentStatus = lead.email_consent_status || "not_requested";
      const consentChannel = lead.email_consent_channel || "";
      const directUrl = window.swayphicsLeadWhatsApp &&
        typeof window.swayphicsLeadWhatsApp.buildUrl === "function"
          ? window.swayphicsLeadWhatsApp.buildUrl(lead.phone)
          : "";
      const primaryAction = cardActions.querySelector('[data-sway-wa-consent-primary="' + id + '"]');
      if (permission === "granted" && consentStatus === "not_requested" && directUrl) {
        if (!primaryAction) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "sway-row-action sway-lead-whatsapp-consent-action sway-lead-whatsapp-primary-action";
          button.dataset.swayWaConsentAction = id;
          button.dataset.swayWaConsentType = "request";
          button.dataset.swayWaConsentPrimary = id;
          button.textContent = "Request consent via WhatsApp";
          cardActions.insertBefore(button, cardActions.firstChild);
        }
      } else if (primaryAction) {
        primaryAction.remove();
      }

      const directLink = menu.querySelector(".sway-lead-whatsapp-link");
      if (directLink) {
        const allowed = permission === "granted";
        directLink.hidden = !allowed;
        directLink.setAttribute("aria-hidden", allowed ? "false" : "true");
        directLink.title = allowed
          ? "WhatsApp contact permission is recorded."
          : "WhatsApp contact is blocked until explicit permission is recorded.";
        let guard = menu.querySelector('[data-sway-wa-guard="' + id + '"]');
        if (!allowed) {
          if (!guard) {
            guard = document.createElement("span");
            guard.className = "sway-lead-whatsapp-consent-action sway-lead-whatsapp-permission-note";
            guard.dataset.swayWaGuard = id;
            directLink.insertAdjacentElement("afterend", guard);
          }
          guard.textContent = "WhatsApp contact blocked · permission not recorded";
          guard.hidden = false;
        } else if (guard) {
          guard.hidden = true;
        }
      }

      if (permission !== "granted") {
        removeActions(menu, id, ["permission", "decline-permission"]);
        const label = permission === "declined" || permission === "revoked"
          ? "Record new WhatsApp opt-in"
          : "Record WhatsApp contact permission";
        makeAction(menu, id, "permission", label);
        if (permission === "unknown") {
          makeAction(menu, id, "decline-permission", "Record WhatsApp contact refusal");
        }
      } else {
        makeAction(menu, id, "revoke-permission", "Withdraw WhatsApp contact permission");
        if (consentStatus === "not_requested") {
          removeActions(menu, id, ["revoke-permission", directUrl ? "request" : "marketing"]);
          if (directUrl) {
            makeAction(menu, id, "request", "Request marketing consent via WhatsApp");
          } else {
            const note = makeAction(menu, id, "marketing", "WhatsApp unavailable · check number");
            note.disabled = true;
            note.title = "A valid international phone number is required before opening WhatsApp.";
          }
        } else if (consentStatus === "sending" && consentChannel === "WhatsApp") {
          removeActions(menu, id, ["revoke-permission", "confirm", "cancel"]);
          makeAction(menu, id, "confirm", "Confirm WhatsApp request sent");
          makeAction(menu, id, "cancel", "Cancel unsent WhatsApp request");
        } else if (consentStatus === "requested" && consentChannel === "WhatsApp") {
          removeActions(menu, id, ["revoke-permission", "marketing"]);
          const note = makeAction(menu, id, "marketing", "WhatsApp consent requested · awaiting response");
          note.disabled = true;
          note.title = "Wait for an explicit response. Do not send another consent request.";
        } else if (consentStatus === "granted" && consentChannel === "WhatsApp") {
          removeActions(menu, id, ["revoke-permission", "marketing"]);
          const note = makeAction(menu, id, "marketing", "WhatsApp marketing consent recorded");
          note.disabled = true;
          note.title = "Marketing is permitted only through WhatsApp.";
        } else {
          removeActions(menu, id, ["revoke-permission", "marketing"]);
          if (consentStatus !== "not_requested") {
            const note = makeAction(menu, id, "marketing", "Consent workflow already used via " + (consentChannel || "another channel"));
            note.disabled = true;
            note.title = "The one-time consent request has already been claimed, sent, or resolved.";
          }
        }
      }
    });
  }

  function consentMessage(lead) {
    const business = String(lead.business_name || "your organisation").trim();
    const contact = String(lead.contact_name || "").trim();
    const greeting = contact ? "Good day " + contact + "," : "Good day,";
    return [
      greeting,
      "",
      "My name is Lesego Gumede, Owner of Swayphics (Pty) Ltd, a South African Creative & Design Lab.",
      "",
      "Before sending any promotional material, we would like to request your permission to send occasional business-to-business marketing messages to " + business + " on WhatsApp about website design and development, branding, company profiles, digital content and related business design services.",
      "",
      "This is a one-time permission request only. We will not send promotional messages unless you explicitly agree. No response will be treated as consent.",
      "",
      "To consent, please reply with your full name, designation and this statement:",
      "\"I consent to receive occasional WhatsApp marketing messages from Swayphics.\"",
      "",
      "You may decline by replying NO, or withdraw consent at any time by replying STOP or contacting info@swayphics.co.za.",
      "",
      "Swayphics (Pty) Ltd",
      "info@swayphics.co.za",
      "https://swayphics.co.za/"
    ].join("\n");
  }

  async function recordPermission(lead, decision) {
    if (decision === "revoke" && !window.confirm("Withdraw WhatsApp contact permission for " + lead.business_name + "? Future WhatsApp contact will be blocked.")) return;
    const source = window.prompt(decision === "revoke"
      ? "Where was the WhatsApp contact-permission withdrawal received?"
      : "Where did this business explicitly opt in to be contacted on WhatsApp? A phone number being listed is not sufficient.");
    if (source === null || !source.trim()) return;
    const evidence = window.prompt(decision === "revoke"
      ? "Paste the exact withdrawal message or a factual record of the request:"
      : "Paste the exact statement or message demonstrating permission to be contacted through WhatsApp:");
    if (evidence === null || !evidence.trim()) return;

    const result = await request("rpc/record_swayphics_lead_whatsapp_contact_permission", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        p_lead_id: lead.id,
        p_decision: decision,
        p_source: source.trim(),
        p_evidence: evidence.trim()
      })
    });
    if (!result || result.success !== true) throw new Error("WhatsApp contact permission was not recorded.");
    await loadRecords(true);
    window.alert(decision === "revoke"
      ? "WhatsApp contact permission withdrawn. WhatsApp contact is now blocked."
      : "WhatsApp contact permission recorded with its source and evidence. The one-time marketing-consent request is still separate.");
  }

  async function claimRequest(lead) {
    const result = await request("rpc/claim_swayphics_lead_whatsapp_consent_request", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ p_lead_id: lead.id })
    });
    if (!result || result.success !== true) throw new Error("The WhatsApp consent request could not be reserved.");
  }

  async function cancelRequest(lead) {
    const confirmed = window.confirm("Confirm that the WhatsApp consent request was NOT sent. This releases the one-time request so it can be prepared again.");
    if (!confirmed) return;
    const result = await request("rpc/cancel_swayphics_lead_whatsapp_consent_request", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ p_lead_id: lead.id })
    });
    if (!result || result.success !== true) throw new Error("The pending WhatsApp request could not be cancelled.");
    await loadRecords(true);
    window.alert("The unsent WhatsApp request was cancelled. The lead remains eligible for one consent request.");
  }

  async function recordRequestSent(lead) {
    const defaultMessage = consentMessage(lead);
    const evidence = window.prompt("Paste the exact WhatsApp consent-request message that was actually sent:", defaultMessage);
    if (evidence === null || !evidence.trim()) return;
    if (!/\bwhatsapp\b/i.test(evidence) || !/\bmarketing\b/i.test(evidence)) {
      window.alert("The sent-message evidence must explicitly refer to WhatsApp marketing. The request remains pending.");
      return;
    }
    const result = await request("rpc/record_swayphics_lead_whatsapp_consent_request_sent", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ p_lead_id: lead.id, p_evidence: evidence.trim() })
    });
    if (!result || result.success !== true) throw new Error("The sent WhatsApp request could not be recorded.");
    await loadRecords(true);
    window.alert("The one-time WhatsApp marketing-consent request has been recorded. Wait for an explicit response; do not request consent again through another channel.");
  }

  async function startRequest(lead) {
    if (!window.swayphicsLeadWhatsApp || typeof window.swayphicsLeadWhatsApp.buildUrl !== "function") {
      throw new Error("The WhatsApp contact helper is unavailable. Refresh the dashboard.");
    }
    const message = consentMessage(lead);
    const url = window.swayphicsLeadWhatsApp.buildUrl(lead.phone, message);
    if (!url) throw new Error("This lead does not have a valid international WhatsApp number.");

    // Open a blank tab synchronously from the user's click so browser popup
    // protection does not block it while the secure claim RPC is running.
    const popup = window.open("about:blank", "_blank");
    if (!popup) throw new Error("The browser blocked the WhatsApp tab. Allow pop-ups for the admin dashboard and try again.");

    try {
      await claimRequest(lead);
      popup.location.href = url;
      try { popup.opener = null; } catch (_) {}
      await loadRecords(true);
      const sent = window.confirm("WhatsApp has opened with the consent request prepared. Switch to WhatsApp and press Send. Click OK only after you have actually sent the message. Click Cancel if you did not send it.");
      if (sent) {
        await recordRequestSent(lead);
      } else {
        const release = window.confirm("You confirmed that the message was not sent. Cancel the pending request and restore eligibility?");
        if (release) {
          await request("rpc/cancel_swayphics_lead_whatsapp_consent_request", {
            method: "POST",
            headers: authHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ p_lead_id: lead.id })
          });
          await loadRecords(true);
        } else {
          window.alert("The request remains locked as pending. Use Confirm WhatsApp request sent or Cancel unsent WhatsApp request after checking WhatsApp.");
        }
      }
    } catch (error) {
      // Do not release a claimed request automatically after an uncertain send
      // result. It remains locked and can be reconciled from the card actions.
      try { popup.close(); } catch (_) {}
      throw error;
    }
  }

  async function handleAction(button) {
    const id = String(button.dataset.swayWaConsentAction || "");
    const lead = records.get(id);
    if (!lead) throw new Error("The Standard Lead record could not be loaded.");
    const type = button.dataset.swayWaConsentType;
    if (type === "permission") {
      await recordPermission(lead, "grant");
    } else if (type === "revoke-permission") {
      await recordPermission(lead, "revoke");
    } else if (type === "decline-permission") {
      await recordPermission(lead, "decline");
    } else if (type === "request") {
      if (lead.whatsapp_contact_permission_status !== "granted" || lead.email_consent_status !== "not_requested") {
        throw new Error("Verified WhatsApp contact permission and an unused consent request are required.");
      }
      await startRequest(lead);
    } else if (type === "confirm") {
      await recordRequestSent(lead);
    } else if (type === "cancel") {
      await cancelRequest(lead);
    }
  }

  document.addEventListener("click", function (event) {
    const button = event.target && event.target.closest
      ? event.target.closest("[data-sway-wa-consent-action]")
      : null;
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    handleAction(button).catch(function (error) {
      window.alert(error.message || "Unable to update WhatsApp consent.");
    });
  }, true);

  function start() {
    loadRecords().catch(function (error) {
      console.warn("Standard Lead WhatsApp-consent workflow could not load:", error);
    });
    observer = new MutationObserver(function () { annotateCards(); });
    const root = cardsRoot();
    if (root) observer.observe(root, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})(window);
