(function () {
  "use strict";
  if (window.swayphicsStandardLeadConsentLoaded) return;
  window.swayphicsStandardLeadConsentLoaded = true;

  const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  const SUPABASE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  const records = new Map();
  const pendingEmailClicks = new Set();
  let loaded = false;
  let loading = null;

  function authHeaders(extra) {
    const token = localStorage.getItem("swayphics_admin_access_token");
    if (!token) throw new Error("Your administrator session has expired. Sign in again.");
    return Object.assign({
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + token,
      Accept: "application/json"
    }, extra || {});
  }

  async function request(path, options) {
    const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, Object.assign({
      method: "GET",
      headers: authHeaders()
    }, options || {}));
    const raw = await response.text();
    let data = null;
    if (raw) {
      try { data = JSON.parse(raw); } catch (_) { data = raw; }
    }
    if (!response.ok) {
      const detail = data && (data.message || data.details || data.hint);
      throw new Error(detail || (typeof data === "string" ? data : response.statusText));
    }
    return data;
  }

  async function rpc(name, values) {
    const result = await request("rpc/" + name, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(values || {})
    });
    if (!result || result.success !== true) {
      throw new Error("The " + name.replace(/_/g, " ") + " action was not confirmed.");
    }
    return result;
  }

  async function loadRecords(force) {
    if (loading && !force) return loading;
    loading = request(
      "leads?select=id,business_name,contact_name,email,phone,status,email_consent_required,email_consent_status,email_consent_requested_at,email_consent_granted_at,email_consent_channel,email_consent_response_name,email_consent_response_role,email_consent_evidence&email_consent_required=eq.true&limit=100"
    ).then(function (rows) {
      records.clear();
      (rows || []).forEach(function (row) { records.set(String(row.id), row); });
      loaded = true;
      annotateCards();
      return records;
    }).catch(function (error) {
      loaded = false;
      throw error;
    }).finally(function () {
      loading = null;
    });
    return loading;
  }

  function injectStyles() {
    if (document.getElementById("swayphics-standard-lead-consent-styles")) return;
    const style = document.createElement("style");
    style.id = "swayphics-standard-lead-consent-styles";
    style.textContent = [
      ".sway-lead-consent-chip{display:inline-flex;align-items:center;align-self:center;max-width:100%;padding:5px 8px;border:1px solid #d9e2f0;border-radius:999px;background:#f6f8fc;color:#44536b;font:700 10px/1.2 Montserrat,Arial,sans-serif;white-space:normal}",
      ".sway-lead-consent-chip[data-consent-state=granted],.sway-lead-consent-chip[data-consent-state=outreach_sent]{border-color:#b8ddc5;background:#f0faf3;color:#17633a}",
      ".sway-lead-consent-chip[data-consent-state=declined],.sway-lead-consent-chip[data-consent-state=revoked]{border-color:#e7c4c4;background:#fff6f6;color:#963c3c}",
      ".sway-lead-consent-action{font:700 10px/1.2 Montserrat,Arial,sans-serif!important}",
      ".sway-lead-consent-menu{display:flex;flex-wrap:wrap;gap:6px;flex-basis:100%;width:100%;margin:5px 0 2px}",
      ".sway-lead-consent-menu[hidden]{display:none!important}",
      ".sway-lead-consent-menu button{border:1px solid #cbd6e7;border-radius:6px;background:#fff;color:#17336b;padding:7px 11px;font:700 10px/1.3 Montserrat,Arial,sans-serif;cursor:pointer}",
      ".sway-lead-consent-menu button:hover{background:#f1f5fb}",
      ".sway-lead-consent-menu button:focus-visible{outline:2px solid #0152f4;outline-offset:2px}"
    ].join("");
    document.head.appendChild(style);
  }

  function leadCardsRoot() {
    return document.getElementById("sway-workspace-main") ||
      document.getElementById("sway-admin-workspace");
  }

  function ensureConsentEntryButtons(root) {
    root.querySelectorAll(".sway-lead-card[data-admin-table-id]").forEach(function (card) {
      const id = String(card.dataset.adminTableId || "");
      const lead = records.get(id);
      if (!lead || lead.email_consent_required !== true) return;

      const actions = card.querySelector(".sway-lead-card-actions");
      if (!actions) return;

      let button = actions.querySelector('[data-lead-email-id="' + id + '"]');
      if (button) return;

      button = document.createElement("button");
      button.type = "button";
      button.className = "sway-row-action sway-lead-email-action";
      button.dataset.leadEmailId = id;
      button.textContent = "Request consent";

      const actionsMenu = actions.querySelector(".sway-lead-actions-menu");
      if (actionsMenu) actions.insertBefore(button, actionsMenu);
      else actions.insertBefore(button, actions.firstChild);
    });
  }

  function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
  }

  function whatsappUrl(lead, message) {
    const helper = window.swayphicsLeadWhatsApp;
    return helper && typeof helper.buildUrl === "function"
      ? helper.buildUrl(lead.phone, message || "")
      : "";
  }

  function statusText(lead) {
    const status = lead.email_consent_status || "not_requested";
    const channel = lead.email_consent_channel || "";
    if (status === "not_requested") return "Initial outreach consent not requested";
    if (status === "sending" || status === "requested") return "Awaiting consent";
    if (status === "granted") return (channel || "Channel") + " consent granted · one initial message only";
    if (status === "outreach_sent") return "Initial outreach sent · consent used";
    if (status === "declined") return "Initial outreach declined";
    if (status === "revoked") return "Initial outreach consent withdrawn";
    return "Initial outreach consent required";
  }

  function makeChannelButton(menu, id, channel, label) {
    let button = menu.querySelector('[data-lead-consent-channel="' + id + '"][data-lead-consent-value="' + channel + '"]');
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.dataset.leadConsentChannel = id;
      button.dataset.leadConsentValue = channel;
      menu.appendChild(button);
    }
    if (button.textContent !== label) button.textContent = label;
    return button;
  }

  function annotateCards() {
    if (!loaded) return;
    const root = leadCardsRoot();
    if (!root) return;
    injectStyles();

    ensureConsentEntryButtons(root);
    root.querySelectorAll("[data-lead-email-id]").forEach(function (emailButton) {
      const id = String(emailButton.dataset.leadEmailId || "");
      const lead = records.get(id);
      if (!lead || lead.email_consent_required !== true) return;
      const actions = emailButton.closest(".sway-lead-card-actions");
      if (!actions) return;

      const status = lead.email_consent_status || "not_requested";
      const channel = lead.email_consent_channel || "";
      const labels = {
        not_requested: "Request consent",
        sending: "Awaiting consent",
        requested: "Awaiting consent",
        granted: "Send initial outreach",
        outreach_sent: "Initial outreach sent",
        declined: "Consent declined",
        revoked: "Consent withdrawn"
      };
      const label = labels[status] || "Consent required";
      if (emailButton.textContent !== label) emailButton.textContent = label;
      emailButton.title = status === "granted"
        ? "Consent permits one initial business-specific outreach message through " + channel + " only."
        : status === "outreach_sent"
          ? "The one initial outreach message has already been sent. This consent does not authorise follow-up marketing."
          : status === "sending" && !channel
            ? "Choose Email or WhatsApp to send the one-time consent request."
            : status === "sending" || status === "requested"
              ? "Awaiting the recipient's consent. Do not send another request."
              : "Request permission to send one initial business-specific outreach message.";
      emailButton.disabled =
        (status === "sending" && Boolean(channel)) ||
        ["requested", "outreach_sent", "declined", "revoked"].includes(status);

      let chip = actions.querySelector('[data-lead-consent-chip="' + id + '"]');
      if (!chip) {
        chip = document.createElement("span");
        chip.className = "sway-lead-consent-chip";
        chip.dataset.leadConsentChip = id;
        emailButton.insertAdjacentElement("afterend", chip);
      }
      chip.dataset.consentState = status;
      const chipLabel = statusText(lead);
      if (chip.textContent !== chipLabel) chip.textContent = chipLabel;

      let menu = actions.querySelector('[data-lead-consent-menu="' + id + '"]');
      if (!menu) {
        menu = document.createElement("div");
        menu.className = "sway-lead-consent-menu";
        menu.dataset.leadConsentMenu = id;
        menu.hidden = true;
        chip.insertAdjacentElement("afterend", menu);
      }
      const canChooseChannel =
        status === "not_requested" ||
        (status === "sending" && !channel);
      if (canChooseChannel) {
        const hasWhatsApp = Boolean(whatsappUrl(lead));
        const whatsappOption = menu.querySelector('[data-lead-consent-channel="' + id + '"][data-lead-consent-value="WhatsApp"]');
        // Put the user's preferred WhatsApp route first when a valid number exists.
        if (hasWhatsApp) {
          makeChannelButton(menu, id, "WhatsApp", "Request via WhatsApp");
        } else if (whatsappOption) {
          whatsappOption.remove();
        }
        if (validEmail(lead.email)) {
          makeChannelButton(menu, id, "Email", "Request via email");
        } else {
          const emailOption = menu.querySelector('[data-lead-consent-channel="' + id + '"][data-lead-consent-value="Email"]');
          if (emailOption) emailOption.remove();
        }
      } else {
        menu.hidden = true;
        if (menu.childElementCount) menu.replaceChildren();
      }

      let action = actions.querySelector('[data-lead-consent-action="' + id + '"]');
      const actionType = status === "requested" ? "record" : status === "granted" ? "revoke" : "";
      if (!actionType && action) {
        action.remove();
        action = null;
      }
      if (actionType && !action) {
        action = document.createElement("button");
        action.type = "button";
        action.className = "sway-row-action sway-lead-consent-action";
        action.dataset.leadConsentAction = id;
        actions.appendChild(action);
      }
      if (actionType && action) {
        action.dataset.leadConsentActionType = actionType;
        const actionLabel = actionType === "record" ? "Record response" : "Withdraw consent";
        if (action.textContent !== actionLabel) action.textContent = actionLabel;
      }
    });
  }

  function toggleChannelMenu(id) {
    const root = leadCardsRoot();
    if (!root) return;
    const menu = root.querySelector('[data-lead-consent-menu="' + id + '"]');
    if (!menu) return;
    const willOpen = menu.hidden;
    root.querySelectorAll(".sway-lead-consent-menu").forEach(function (item) { item.hidden = true; });
    menu.hidden = !willOpen;
  }

  function consentRequestMessage(lead, channel) {
    const business = String(lead.business_name || "your organisation").trim();
    const contact = String(lead.contact_name || "").trim();
    const greeting = contact ? "Good day " + contact + "," : "Good day,";
    const channelWord = channel === "WhatsApp" ? "WhatsApp" : "email";
    return [
      greeting,
      "",
      "My name is Lesego Gumede, Owner of Swayphics (Pty) Ltd, a South African Creative & Design Lab.",
      "",
      "We are asking permission to send " + business + " one initial, personalised business outreach message by " + channelWord + ". That single message will highlight a few relevant gaps or missed opportunities in your business, based on publicly available information, and explain how Swayphics may be able to help address them.",
      "",
      "This is not a subscription and does not authorise ongoing marketing or follow-up messages. We will send only this one initial outreach message if an authorised representative explicitly consents. No response will be treated as no consent.",
      "",
      "To consent, please reply with your full name and designation and confirm:",
      "\"I consent to receive one initial business outreach message by " + channelWord + " from Swayphics about potential improvements identified for " + business + ".\"",
      "",
      "You may decline by replying NO. You may withdraw consent before the initial message is sent by replying STOP or contacting info@swayphics.co.za.",
      "",
      "Swayphics (Pty) Ltd",
      "info@swayphics.co.za",
      "https://swayphics.co.za/"
    ].join("\n");
  }

  function initialOutreachTemplate(lead) {
    const business = String(lead.business_name || "your business").trim();
    const contact = String(lead.contact_name || "").trim();
    const greeting = contact ? "Good day " + contact + "," : "Good day,";
    return [
      greeting,
      "",
      "Thank you for consenting to receive one initial outreach message from Swayphics.",
      "",
      "After reviewing " + business + ", we noticed a few opportunities that may be worth addressing:",
      "",
      "1. [Insert the first specific, verified business gap]",
      "2. [Insert another specific, verified business gap, if applicable]",
      "",
      "Why this matters: [explain the likely customer or business impact, supported by the evidence]. Swayphics could help by [connect the verified gaps to a relevant service or solution].",
      "",
      "Would you be open to a brief conversation about these opportunities? You can choose a convenient time here: https://booking.swayphics.co.za",
      "",
      "Kind regards,",
      "Lesego Gumede",
      "Swayphics (Pty) Ltd",
      "https://swayphics.co.za/"
    ].join("\n");
  }

  function hasUnfilledPlaceholder(message) {
    return /\[[^\]]+\]/.test(String(message || ""));
  }

  function openConsentRequestEmail(lead) {
    if (!validEmail(lead.email)) throw new Error("This lead does not have a valid email address.");
    if (typeof window.swayphicsOpenCampaignEmailComposer !== "function") {
      throw new Error("Swayphics Mail is unavailable. Refresh the dashboard and try again.");
    }
    const business = String(lead.business_name || "your organisation").trim();
    window.swayphicsOpenCampaignEmailComposer({
      recipientEmail: lead.email,
      recipientName: lead.contact_name || business,
      businessName: business,
      leadId: lead.id,
      subject: "One-time permission request | Swayphics and " + business,
      message: consentRequestMessage(lead, "Email"),
      emailConsentAction: "permission_request",
      allowProposalTypes: false,
      onSent: async function (result) {
        await loadRecords(true);
        if (!result || result.email_consent_recorded !== true) {
          throw new Error(result && result.email_consent_record_error
            ? result.email_consent_record_error
            : "The request email was sent, but its status could not be verified. Reconcile the lead record before doing anything further.");
        }
      }
    });
  }

  async function startWhatsAppConsentRequest(lead) {
    const message = consentRequestMessage(lead, "WhatsApp");
    const url = whatsappUrl(lead, message);
    if (!url) throw new Error("This lead does not have a valid WhatsApp number.");
    const popup = window.open("about:blank", "_blank");
    if (!popup) throw new Error("The browser blocked the WhatsApp tab. Allow pop-ups for the admin dashboard and try again.");
    try {
      await rpc("claim_swayphics_lead_whatsapp_consent_request", { p_lead_id: lead.id });
      popup.location.href = url;
      try { popup.opener = null; } catch (_) {}
      await loadRecords(true);
      const sent = window.confirm("WhatsApp has opened with the one-time consent request prepared. Press Send in WhatsApp. Select OK here only after the request has actually been sent.");
      if (sent) {
        await rpc("record_swayphics_lead_whatsapp_consent_request_sent", {
          p_lead_id: lead.id,
          p_evidence: message
        });
        await loadRecords(true);
        window.alert("The one-time initial-outreach consent request has been recorded. Wait for the recipient's response; do not approach them again for this consent.");
      } else {
        const unsent = window.confirm("Confirm that the consent request was not sent. Only confirm if you did not press Send.");
        if (unsent) {
          await rpc("cancel_swayphics_lead_whatsapp_consent_request", { p_lead_id: lead.id });
          await loadRecords(true);
        } else {
          window.alert("The request remains locked as in progress. Reconcile whether it was sent before taking any further action.");
        }
      }
    } catch (error) {
      try { popup.close(); } catch (_) {}
      throw error;
    }
  }

  function openInitialOutreachEmailComposer(lead) {
    if (lead.email_consent_channel !== "Email" || lead.email_consent_status !== "granted") {
      throw new Error("A recorded Email consent grant is required before sending the initial outreach.");
    }
    if (typeof window.swayphicsOpenCampaignEmailComposer !== "function") {
      throw new Error("Swayphics Mail is unavailable. Refresh the dashboard and try again.");
    }
    const business = String(lead.business_name || "your organisation").trim();
    window.swayphicsOpenCampaignEmailComposer({
      recipientEmail: lead.email,
      recipientName: lead.contact_name || business,
      businessName: business,
      leadId: lead.id,
      subject: "A few opportunities for " + business + " | Swayphics",
      message: initialOutreachTemplate(lead),
      emailConsentAction: "initial_outreach",
      allowProposalTypes: false,
      onSent: async function (result) {
        await loadRecords(true);
        if (!result || result.initial_outreach_recorded !== true) {
          throw new Error(result && result.initial_outreach_record_error
            ? result.initial_outreach_record_error
            : "The email was sent, but its one-time outreach status could not be verified. Do not send it again until the record is reconciled.");
        }
      }
    });
  }

  async function startWhatsAppInitialOutreach(lead) {
    if (lead.email_consent_channel !== "WhatsApp" || lead.email_consent_status !== "granted") {
      throw new Error("A recorded WhatsApp consent grant is required before sending the initial outreach.");
    }
    const popup = window.open("about:blank", "_blank");
    if (!popup) throw new Error("The browser blocked the WhatsApp tab. Allow pop-ups for the admin dashboard and try again.");
    try {
      const message = window.prompt(
        "Prepare the single initial outreach message. Include only verified gaps specific to this business, and replace every bracketed placeholder.",
        initialOutreachTemplate(lead)
      );
      if (message === null) {
        popup.close();
        return;
      }
      if (message.trim().length < 80 || hasUnfilledPlaceholder(message)) {
        popup.close();
        throw new Error("Complete the message with specific, verified business gaps and remove all bracketed placeholders before sending.");
      }
      const url = whatsappUrl(lead, message);
      if (!url) throw new Error("This lead does not have a valid WhatsApp number.");
      await rpc("claim_swayphics_lead_initial_outreach", { p_lead_id: lead.id });
      popup.location.href = url;
      try { popup.opener = null; } catch (_) {}
      await loadRecords(true);
      const sent = window.confirm("WhatsApp has opened with the initial outreach prepared. Press Send in WhatsApp. Select OK here only after the message has actually been sent.");
      if (sent) {
        await rpc("record_swayphics_lead_initial_outreach_sent", {
          p_lead_id: lead.id,
          p_evidence: message.trim()
        });
        await loadRecords(true);
        window.alert("The one-time initial outreach has been recorded as sent. This consent does not authorise follow-up marketing.");
      } else {
        const unsent = window.confirm("Confirm that the initial outreach was not sent. Only confirm if you did not press Send.");
        if (unsent) {
          await rpc("cancel_swayphics_lead_initial_outreach", { p_lead_id: lead.id });
          await loadRecords(true);
        } else {
          window.alert("The initial outreach remains locked as in progress. Reconcile whether it was sent before taking any further action.");
        }
      }
    } catch (error) {
      try { popup.close(); } catch (_) {}
      throw error;
    }
  }

  async function recordResponse(lead, decision) {
    const channel = lead.email_consent_channel === "WhatsApp" ? "WhatsApp" : "Email";
    const responseName = window.prompt("Full name of the person who replied (required for a consent grant):");
    if (responseName === null) return;
    const responseRole = window.prompt("Their designation or authority to respond for the business (required for a consent grant):");
    if (responseRole === null) return;
    if (decision === "grant" && (!responseName.trim() || !responseRole.trim())) {
      window.alert("A full name and designation are required to record consent.");
      return;
    }
    const evidence = window.prompt(
      decision === "grant"
        ? "Paste the exact written reply consenting to one initial business outreach message by " + channel + ":"
        : "Paste the exact written reply declining the one initial business outreach message:"
    );
    if (evidence === null || !evidence.trim()) return;
    if (decision === "grant" &&
        !/\b(yes|consent|agree|approve|opt[ -]?in)\b/i.test(evidence)) {
      window.alert("The reply must clearly confirm agreement to the one-time request. No change was made.");
      return;
    }
    await rpc("record_swayphics_lead_email_consent", {
      p_lead_id: lead.id,
      p_decision: decision,
      p_response_name: responseName.trim(),
      p_response_role: responseRole.trim(),
      p_evidence: evidence.trim()
    });
    await loadRecords(true);
    window.alert(decision === "grant"
      ? "Consent recorded. One initial outreach message may now be sent through " + channel + " only."
      : "The refusal has been recorded. No initial outreach message will be sent.");
  }

  async function revokeConsent(lead) {
    const confirmed = window.confirm("Withdraw consent for the one initial outreach message to " + lead.business_name + "? The message will remain blocked.");
    if (!confirmed) return;
    const evidence = window.prompt("Paste the withdrawal message or record how the withdrawal was communicated:");
    if (evidence === null || !evidence.trim()) return;
    const responseName = window.prompt("Name of the person who withdrew consent (if known):") || "";
    const responseRole = window.prompt("Their designation (if known):") || "";
    await rpc("record_swayphics_lead_email_consent", {
      p_lead_id: lead.id,
      p_decision: "revoke",
      p_response_name: responseName.trim(),
      p_response_role: responseRole.trim(),
      p_evidence: evidence.trim()
    });
    await loadRecords(true);
    window.alert("Consent withdrawn. The initial outreach remains blocked.");
  }

  async function beginConsentRequest(lead) {
    await rpc("begin_swayphics_lead_consent_request", { p_lead_id: lead.id });
    if (typeof window.swayphicsRefreshLeadStageAfterConsent === "function") {
      await window.swayphicsRefreshLeadStageAfterConsent();
    }
    await loadRecords(true);
    annotateCards();
    return records.get(String(lead.id)) || lead;
  }

  async function handleEmailButton(button) {
    const id = String(button.dataset.leadEmailId || "");
    if (!loaded) await loadRecords();
    const lead = records.get(id);
    if (!lead || lead.email_consent_required !== true) return;
    const status = lead.email_consent_status || "not_requested";
    const channel = lead.email_consent_channel || "";
    if (status === "not_requested") {
      // The first click records the stage transition and opens the channel chooser.
      const startedLead = await beginConsentRequest(lead);
      if (!whatsappUrl(startedLead) && validEmail(startedLead.email)) {
        openConsentRequestEmail(startedLead);
      } else {
        toggleChannelMenu(id);
      }
    } else if (status === "sending" && !channel) {
      toggleChannelMenu(id);
    } else if (status === "sending") {
      window.alert("Awaiting consent. Check the selected channel before taking further action.");
    } else if (status === "requested") {
      window.alert("Awaiting consent from the recipient. Wait for the response and record it; do not send another request through the other channel.");
    } else if (status === "granted" && lead.email_consent_channel === "Email") {
      openInitialOutreachEmailComposer(lead);
    } else if (status === "granted" && lead.email_consent_channel === "WhatsApp") {
      await startWhatsAppInitialOutreach(lead);
    } else if (status === "outreach_sent") {
      window.alert("The one initial outreach message has already been sent. This consent does not authorise follow-up marketing.");
    } else {
      window.alert("Consent was declined or withdrawn. The initial outreach remains blocked.");
    }
  }

  async function handleChannelButton(button) {
    const id = String(button.dataset.leadConsentChannel || "");
    const lead = records.get(id);
    if (!lead) throw new Error("The Standard Lead record could not be loaded.");
    const channel = button.dataset.leadConsentValue;
    const menu = button.closest(".sway-lead-consent-menu");
    if (menu) menu.hidden = true;
    const canChooseChannel =
      lead.email_consent_status === "not_requested" ||
      (lead.email_consent_status === "sending" && !lead.email_consent_channel);
    if (!canChooseChannel) {
      throw new Error("This one-time consent request has already been claimed or sent.");
    }
    if (channel === "Email") openConsentRequestEmail(lead);
    else if (channel === "WhatsApp") await startWhatsAppConsentRequest(lead);
  }

  async function handleConsentAction(button) {
    if (!loaded) await loadRecords();
    const id = String(button.dataset.leadConsentAction || "");
    const lead = records.get(id);
    if (!lead) throw new Error("The lead consent record could not be loaded.");
    if (button.dataset.leadConsentActionType === "record") {
      const choice = window.prompt("Enter GRANT if an authorised representative consented to the one initial outreach message, or DECLINE if they refused:");
      if (choice === null) return;
      const decision = choice.trim().toLowerCase();
      if (!["grant", "granted", "decline", "declined"].includes(decision)) {
        window.alert("Enter GRANT or DECLINE. No change was made.");
        return;
      }
      await recordResponse(lead, decision.startsWith("grant") ? "grant" : "decline");
    } else if (button.dataset.leadConsentActionType === "revoke") {
      await revokeConsent(lead);
    }
  }

  document.addEventListener("click", function (event) {
    const channelButton = event.target && event.target.closest ? event.target.closest("[data-lead-consent-channel]") : null;
    if (channelButton) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      handleChannelButton(channelButton).catch(function (error) {
        window.alert(error.message || "Unable to start the consent request.");
      });
      return;
    }

    const consentButton = event.target && event.target.closest ? event.target.closest("[data-lead-consent-action]") : null;
    if (consentButton) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      handleConsentAction(consentButton).catch(function (error) {
        window.alert(error.message || "Unable to update the consent record.");
      });
      return;
    }

    const emailButton = event.target && event.target.closest ? event.target.closest("[data-lead-email-id]") : null;
    if (!emailButton) return;
    const id = String(emailButton.dataset.leadEmailId || "");
    if (!loaded) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      if (pendingEmailClicks.has(id)) return;
      pendingEmailClicks.add(id);
      loadRecords().then(function () {
        pendingEmailClicks.delete(id);
        const currentButton = Array.from(document.querySelectorAll("[data-lead-email-id]"))
          .find(function (candidate) { return String(candidate.dataset.leadEmailId || "") === id; });
        if (currentButton && !currentButton.disabled) currentButton.click();
      }).catch(function (error) {
        pendingEmailClicks.delete(id);
        window.alert(error.message || "Unable to check the lead's consent status.");
      });
      return;
    }
    if (records.has(id)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      handleEmailButton(emailButton).catch(function (error) {
        window.alert(error.message || "Unable to open the consent workflow.");
      });
    }
  }, true);

  function start() {
    const observerTarget =
      document.getElementById("sway-admin-workspace") || document.body;
    if (observerTarget) {
      const observer = new MutationObserver(function () { annotateCards(); });
      observer.observe(observerTarget, { childList: true, subtree: true });
    }

    loadRecords().catch(function (error) {
      console.warn("Standard Lead initial-outreach consent workflow could not load:", error);
    });
    annotateCards();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
