(function () {
  "use strict";

  var SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  var PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  var quoteRows = new Map();
  var leadRows = new Map();
  var leadPortalRows = new Map();
  var leadPortalAccessTableAvailable = false;
  var responseRows = new Map();
  var reviewLinkRows = new Map();
  var refreshInFlight = null;
  var observer = null;
  var renderTimer = null;

  function adminToken() {
    try {
      return localStorage.getItem("swayphics_admin_access_token") || "";
    } catch (_) {
      return "";
    }
  }

  function notify(message) {
    if (typeof window.swayAlert === "function") window.swayAlert(message);
    else window.alert(message);
  }

  function authHeaders(extra) {
    var token = adminToken();
    if (!token) throw new Error("Your Swayphics admin session has expired. Sign in again.");
    var headers = {
      "apikey": PUBLISHABLE_KEY,
      "Authorization": "Bearer " + token
    };
    Object.keys(extra || {}).forEach(function (key) { headers[key] = extra[key]; });
    return headers;
  }

  async function request(path, options) {
    var response = await fetch(SUPABASE_URL + path, Object.assign({
      method: "GET",
      headers: authHeaders()
    }, options || {}));
    var body = {};
    try { body = await response.json(); } catch (_) {}
    if (!response.ok) {
      var requestError = new Error(body.message || body.error_description || body.error || "The proposal service could not complete the request.");
      requestError.httpStatus = response.status;
      throw requestError;
    }
    return body;
  }

  async function rpc(name, payload) {
    return request("/rest/v1/rpc/" + name, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload || {})
    });
  }

  async function refreshQuoteState() {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async function () {
      if (window.swayphicsAdminSessionReady) {
        await window.swayphicsAdminSessionReady;
      }
      var [quotes, responses, links, leads, portalTokens] = await Promise.all([
        request("/rest/v1/quotes?select=id,status,quote_number,proposal_id,proposal_version_id,valid_until&order=created_at.desc"),
        request("/rest/v1/quote_review_responses?select=quote_id,decision,respondent_name,respondent_email,message,submitted_at&order=submitted_at.desc"),
        request("/rest/v1/quote_review_links?select=id,quote_id,expires_at,revoked_at,responded_at&order=created_at.desc"),
        request("/rest/v1/leads?select=id,business_name,contact_name,email,service_interest,email_consent_required,email_consent_status,converted_client_id,status&order=created_at.desc"),
        request("/rest/v1/swayphics_lead_portal_tokens?select=id,lead_id,active,expires_at,last_used_at,created_at&order=created_at.desc").then(function (rows) { leadPortalAccessTableAvailable = true; return rows; }).catch(function (error) { leadPortalAccessTableAvailable = false; console.warn("Prospect portal access status is unavailable until its migration is applied:", error); return []; })
      ]);
      quoteRows = new Map((Array.isArray(quotes) ? quotes : []).map(function (row) {
        return [String(row.id), row];
      }));
      responseRows = new Map();
      (Array.isArray(responses) ? responses : []).forEach(function (row) {
        var key = String(row.quote_id);
        if (!responseRows.has(key)) responseRows.set(key, row);
      });
      reviewLinkRows = new Map();
      (Array.isArray(links) ? links : []).forEach(function (row) {
        var key = String(row.quote_id);
        if (!reviewLinkRows.has(key)) reviewLinkRows.set(key, row);
      });
      leadRows = new Map((Array.isArray(leads) ? leads : []).map(function (row) {
        return [String(row.id), row];
      }));
      leadPortalRows = new Map();
      (Array.isArray(portalTokens) ? portalTokens : []).forEach(function (row) {
        var key = String(row.lead_id);
        if (!leadPortalRows.has(key)) leadPortalRows.set(key, row);
      });
    })();
    try {
      await refreshInFlight;
    } finally {
      refreshInFlight = null;
    }
  }

  function quoteIdFromCard(card) {
    var value = String(card.getAttribute("data-ai-record") || "");
    return value.indexOf("quotes:") === 0 ? value.slice(7) : "";
  }

  function addAction(card, quoteId, row) {
    var editButton = card.querySelector('button[data-edit="quotes"]');
    if (!editButton) return;

    var response = responseRows.get(quoteId);
    var activeLink = reviewLinkRows.get(quoteId);
    var expiresAt = activeLink && activeLink.expires_at ? new Date(activeLink.expires_at) : null;
    var canRevoke = activeLink && !activeLink.revoked_at && !activeLink.responded_at;
    var isActive = canRevoke && expiresAt &&
      !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() > Date.now();
    var deliveryState = response
      ? "response"
      : row.status === "draft" && row.proposal_id && row.proposal_version_id
        ? "draft"
        : row.status === "sent"
          ? (isActive ? "sent-active" : canRevoke ? "sent-expired" : "sent-inactive")
          : "";

    var previousAction = card.querySelector("[data-proposal-delivery-action]");
    var previousState = previousAction && previousAction.getAttribute("data-proposal-delivery-state");
    var previousRevoke = card.querySelector("[data-proposal-revoke-action]");
    if (previousAction && previousState === deliveryState &&
        (!["sent-active", "sent-expired"].includes(deliveryState) || previousRevoke)) {
      return;
    }
    if (previousAction) previousAction.remove();
    if (previousRevoke) previousRevoke.remove();
    if (!deliveryState) return;

    var action = document.createElement("button");
    action.type = "button";
    action.className = "sway-row-action";
    action.setAttribute("data-proposal-delivery-action", quoteId);
    action.setAttribute("data-proposal-delivery-state", deliveryState);

    if (deliveryState === "response") {
      action.textContent = "View client response";
      action.addEventListener("click", function () { showResponse(response, row); });
    } else if (deliveryState === "draft") {
      action.textContent = "Send for review";
      action.addEventListener("click", function () { sendForReview(quoteId, row, action); });
    } else {
      action.textContent = isActive ? "Awaiting response" : deliveryState === "sent-expired" ? "Review link expired" : "Review link unavailable";
      action.disabled = true;
      action.classList.add("proposal-delivery-static");
      editButton.insertAdjacentElement("afterend", action);
      if (canRevoke) {
        var revoke = document.createElement("button");
        revoke.type = "button";
        revoke.className = "sway-row-action danger";
        revoke.setAttribute("data-proposal-revoke-action", quoteId);
        revoke.textContent = isActive ? "Revoke link" : "Reset expired quote";
        revoke.addEventListener("click", function () {
          revokeReviewLink(quoteId, activeLink, revoke);
        });
        action.insertAdjacentElement("afterend", revoke);
      }
      return;
    }
    editButton.insertAdjacentElement("afterend", action);
  }


  function leadIdFromCard(card) {
    var value = String(card.getAttribute("data-ai-record") || "");
    return value.indexOf("leads:") === 0 ? value.slice(6) : "";
  }

  async function issueProspectPortal(leadId, lead, button) {
    var originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Preparing...";
    var issued = null;
    var emailAttempted = false;
    try {
      issued = await rpc("admin_issue_swayphics_lead_portal", { p_lead_id: leadId });
      if (!issued || issued.ok !== true || !issued.token || !issued.recipient_email) {
        throw new Error(issued && issued.error ? issued.error : "The secure prospect workspace could not be prepared.");
      }
      var portalUrl = "https://swayphics.co.za/client-portal/?mode=prospect&token=" + encodeURIComponent(issued.token);
      var business = String(issued.business_name || lead.business_name || "your business").trim();
      var recipient = String(issued.contact_name || lead.contact_name || "").trim();
      var greeting = recipient ? "Hello " + escapeHtml(recipient) + "," : "Hello,";
      var expiry = expiryLabel(issued.expires_at);
      var htmlMessage =
        "<p>" + greeting + "</p>" +
        "<p>Swayphics has prepared a secure workspace for <strong>" + escapeHtml(business) + "</strong>.</p>" +
        "<p>You can use the workspace to tell us about your business and select the services you would like to discuss. Your approved proposal and quotation will appear there when they are ready for review.</p>" +
        '<p style="margin:24px 0;"><a href="' + portalUrl + '" style="display:inline-block;background:#0152F4;color:#FFFFFF;text-decoration:none;padding:13px 20px;border-radius:8px;font-weight:700;">Open your Swayphics workspace</a></p>' +
        "<p>This private access link expires on " + escapeHtml(expiry) + ". Please do not forward it, as it is linked to your business record.</p>" +
        "<p>Kind regards,<br><strong>Swayphics</strong></p>";
      button.textContent = "Sending invitation...";
      emailAttempted = true;
      var emailPayload = {
        contact_type: "lead",
        contact_id: issued.lead_id,
        recipient_email: issued.recipient_email,
        subject: business + " | Your Swayphics workspace",
        message: htmlMessage,
        proposal_type: "not-website-related"
      };
      if (lead.email_consent_required === true) emailPayload.email_consent_action = "marketing";
      var emailResult = await request("/functions/v1/send-email", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(emailPayload)
      });
      if (!emailResult || emailResult.success !== true) {
        throw new Error(emailResult && emailResult.error ? emailResult.error : "The invitation email could not be confirmed.");
      }
      button.disabled = true;
      button.textContent = "Workspace invitation sent";
      try {
        await refreshQuoteState();
        renderActions();
      } catch (refreshError) {
        notify("The prospect workspace invitation was sent to " + issued.recipient_email + ", but the dashboard could not refresh. Reload the Leads workspace before issuing another link.");
        return;
      }
      notify("Prospect workspace invitation sent to " + issued.recipient_email + ". The link expires on " + expiry + ".");
    } catch (error) {
      if (issued && !emailAttempted) {
        button.disabled = false;
        button.textContent = originalText;
      } else if (issued && emailAttempted) {
        button.disabled = true;
        button.textContent = "Check invitation delivery";
      } else {
        button.disabled = false;
        button.textContent = originalText;
      }
      notify((error && error.message ? error.message : "The prospect workspace invitation could not be sent.") +
        (issued && emailAttempted ? " The link may already have been delivered. Check Swayphics Mail before issuing another invitation." : ""));
    }
  }

  async function revokeProspectPortal(leadId, button) {
    if (!window.confirm("Revoke this prospect workspace link? The recipient will no longer be able to open the prospect workspace.")) return;
    var originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Revoking...";
    try {
      var result = await rpc("admin_revoke_swayphics_lead_portal", { p_lead_id: leadId });
      if (!result || result.ok !== true) {
        throw new Error(result && result.error ? result.error : "Prospect workspace access could not be revoked.");
      }
      await refreshQuoteState();
      renderActions();
      notify(result.revoked_count ? "Prospect workspace access has been revoked." : "There was no active prospect workspace link to revoke.");
    } catch (error) {
      button.disabled = false;
      button.textContent = originalText;
      notify(error && error.message ? error.message : "Prospect workspace access could not be revoked.");
    }
  }

  function addProspectPortalAction(card, leadId, lead) {
    var editButton = card.querySelector('button[data-edit="leads"]');
    if (!editButton) return;
    var existingAction = card.querySelector("[data-prospect-portal-action]");
    var existingRevoke = card.querySelector("[data-prospect-portal-revoke]");
    var portal = leadPortalRows.get(leadId);
    if (!leadPortalAccessTableAvailable) {
      var pending = document.createElement("button");
      pending.type = "button";
      pending.className = "sway-row-action proposal-delivery-static";
      pending.disabled = true;
      pending.setAttribute("data-prospect-portal-action", leadId);
      pending.setAttribute("data-prospect-portal-state", "pending");
      pending.textContent = "Portal setup pending";
      pending.title = "Apply the prospect portal database migration before issuing prospect access.";
      if (existingAction && existingAction.getAttribute("data-prospect-portal-state") === "pending") return;
      if (existingAction) existingAction.remove();
      if (existingRevoke) existingRevoke.remove();
      editButton.insertAdjacentElement("afterend", pending);
      return;
    }
    var expiresAt = portal && portal.expires_at ? new Date(portal.expires_at) : null;
    var portalActive = Boolean(portal && portal.active && expiresAt &&
      !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() > Date.now());
    var state = portalActive ? "active" : "issue";
    if (existingAction && existingAction.getAttribute("data-prospect-portal-state") === state &&
        (state !== "active" || existingRevoke)) return;
    if (existingAction) existingAction.remove();
    if (existingRevoke) existingRevoke.remove();

    if (portalActive) {
      var active = document.createElement("button");
      active.type = "button";
      active.className = "sway-row-action proposal-delivery-static";
      active.disabled = true;
      active.setAttribute("data-prospect-portal-action", leadId);
      active.setAttribute("data-prospect-portal-state", "active");
      active.textContent = "Workspace access active";
      active.title = "This private prospect workspace link is active until " + expiryLabel(portal.expires_at) + ".";
      editButton.insertAdjacentElement("afterend", active);

      var revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "sway-row-action danger";
      revoke.setAttribute("data-prospect-portal-revoke", leadId);
      revoke.textContent = "Revoke access";
      revoke.addEventListener("click", function () { revokeProspectPortal(leadId, revoke); });
      active.insertAdjacentElement("afterend", revoke);
      return;
    }

    var terminal = Boolean(lead.converted_client_id ||
      ["won", "lost", "not interested"].includes(String(lead.status || "").toLowerCase()));
    var noEmail = !String(lead.email || "").trim();
    var consentMissing = lead.email_consent_required === true &&
      String(lead.email_consent_status || "").toLowerCase() !== "granted";
    var action = document.createElement("button");
    action.type = "button";
    action.className = "sway-row-action";
    action.setAttribute("data-prospect-portal-action", leadId);
    action.setAttribute("data-prospect-portal-state", "issue");
    action.textContent = "Issue prospect workspace";
    action.disabled = terminal || noEmail || consentMissing;
    if (terminal) action.title = "This lead is closed or already converted.";
    else if (noEmail) action.title = "Add an email address before issuing prospect access.";
    else if (consentMissing) action.title = "Recorded email consent is required before sending the prospect workspace invitation.";
    action.addEventListener("click", function () {
      if (!window.confirm("Issue a private prospect workspace link and email it to " + String(lead.email || "the saved lead address") + "?")) return;
      issueProspectPortal(leadId, lead, action);
    });
    editButton.insertAdjacentElement("afterend", action);
  }
  function renderActions() {
    document.querySelectorAll('article[data-ai-record^="quotes:"]').forEach(function (card) {
      var quoteId = quoteIdFromCard(card);
      var row = quoteRows.get(quoteId);
      if (!row) return;
      addAction(card, quoteId, row);
    });
    document.querySelectorAll('article[data-ai-record^="leads:"]').forEach(function (card) {
      var leadId = leadIdFromCard(card);
      var lead = leadRows.get(leadId);
      if (!lead) return;
      addProspectPortalAction(card, leadId, lead);
    });
  }

  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = window.setTimeout(function () {
      renderTimer = null;
      var missingQuote = Array.prototype.some.call(
        document.querySelectorAll('article[data-ai-record^="quotes:"]'),
        function (card) {
          var id = quoteIdFromCard(card);
          return id && !quoteRows.has(id);
        }
      );
      var missingLead = Array.prototype.some.call(
        document.querySelectorAll('article[data-ai-record^="leads:"]'),
        function (card) {
          var id = leadIdFromCard(card);
          return id && !leadRows.has(id);
        }
      );
      if (missingQuote || missingLead) {
        refreshQuoteState().then(renderActions).catch(function () { renderActions(); });
      } else {
        renderActions();
      }
    }, 180);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function expiryLabel(value) {
    if (!value) return "the expiry date shown on the review page";
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return "the expiry date shown on the review page";
    return new Intl.DateTimeFormat("en-ZA", { dateStyle: "long" }).format(date);
  }

  async function proposalSectionsForQuote(quoteId) {
    var quotes = await request(
      "/rest/v1/quotes?select=proposal_version_id&id=eq." +
      encodeURIComponent(quoteId) + "&limit=1"
    );
    var quoteRow = Array.isArray(quotes) ? quotes[0] : null;
    var versionId = quoteRow && quoteRow.proposal_version_id;
    if (!versionId) return {};
    var versions = await request(
      "/rest/v1/lead_proposal_versions?select=structured_content&id=eq." +
      encodeURIComponent(versionId) + "&limit=1"
    );
    var versionRow = Array.isArray(versions) ? versions[0] : null;
    var structured = versionRow && versionRow.structured_content;
    if (typeof structured === "string") {
      try { structured = JSON.parse(structured); } catch (_) { structured = {}; }
    }
    return structured && structured.sections && typeof structured.sections === "object"
      ? structured.sections
      : {};
  }

  function emailParagraph(value) {
    return String(value || "").trim()
      ? "<p>" + escapeHtml(String(value).trim()).replace(/\r?\n/g, "<br>") + "</p>"
      : "";
  }

  function emailBulletList(value) {
    var lines = String(value || "").split(/\r?\n/)
      .map(function (line) {
        return line.replace(/^\s*(?:[•*\-]|\d+[.)])\s*/, "").trim();
      })
      .filter(Boolean);
    if (!lines.length) return "";
    return "<ul>" +
      lines.map(function (line) { return "<li>" + escapeHtml(line) + "</li>"; }).join("") +
      "</ul>";
  }

  async function sendForReview(quoteId, quote, button) {
    if (!window.confirm("Send this approved proposal and its linked quotation to the saved lead or client email address?")) return;
    var originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Preparing...";
    var issued = null;
    var emailSendAttempted = false;
    var emailSent = false;
    try {
      issued = await rpc("admin_issue_swayphics_quote_review", { p_quote_id: quoteId });
      if (!issued || !issued.token || !issued.review_link_id || !issued.recipient_email) {
        throw new Error("The secure review link could not be prepared.");
      }

      var issuedAt = new Date().toISOString();
      var reviewUrl = "https://swayphics.co.za/proposal-review/?token=" +
        encodeURIComponent(issued.token) + "&issued=" + encodeURIComponent(issuedAt);
      var recipient = String(issued.recipient_name || "").trim();
      var business = String(issued.business_name || "your business").trim();
      var greeting = recipient ? "Hello " + escapeHtml(recipient) + "," : "Hello,";
      var quoteLabel = escapeHtml(issued.quote_number || "your quotation");
      var proposalTitle = escapeHtml(issued.proposal_title || "your proposal");
      var primerSections = {};
      try {
        primerSections = await proposalSectionsForQuote(issued.quote_id);
      } catch (sectionError) {
        // The quote review page remains the authoritative, complete proposal.
        // Keep the email useful without inventing the prospect's specific goals.
        console.warn("Proposal primer sections could not be loaded:", sectionError);
      }
      var bigIdea = String(primerSections.big_idea || "").trim();
      var goals = emailBulletList(primerSections.goals || "");
      var htmlMessage =
        "<p>" + greeting + "</p>" +
        "<p><strong>" + proposalTitle + "</strong> outlines the main Phase 1 deliverables for <strong>" + escapeHtml(business) +
          "</strong>, with the scope and commercial details presented together for a clear decision.</p>" +
        (bigIdea ? "<h3>The big idea</h3>" + emailParagraph(bigIdea) : "") +
        (goals ? "<h3>Project goals</h3>" + goals : "") +
        "<h3>Next steps</h3>" +
        "<ol>" +
          "<li>Accept the quotation.</li>" +
          "<li>Sign the service agreement.</li>" +
          "<li>Pay the initial deposit to schedule the project.</li>" +
        "</ol>" +
        "<p>The proposal and quotation are ready for review. The quotation reference is <strong>" +
          quoteLabel + "</strong>.</p>" +
        '<p style="margin:24px 0;"><a href="' + reviewUrl + '" style="display:inline-block;background:#0152F4;color:#FFFFFF;text-decoration:none;padding:13px 20px;border-radius:8px;font-weight:700;">Review Quote</a></p>' +
        "<p>This private review link is available until " + escapeHtml(expiryLabel(issued.expires_at)) +
          ". You can accept or decline the quotation directly on the review page.</p>" +
        "<p>Kind regards,<br><strong>Swayphics</strong></p>";

      button.textContent = "Sending...";
      emailSendAttempted = true;
      var emailPayload = {
        contact_type: issued.contact_type,
        contact_id: issued.contact_id,
        recipient_email: issued.recipient_email,
        subject: business + " | Proposal & Next Steps",
        message: htmlMessage,
        proposal_type: "not-website-related"
      };
      if (issued.contact_type === "lead" && issued.requires_email_consent === true) {
        emailPayload.email_consent_action = "marketing";
      }
      var emailResult = await request("/functions/v1/send-email", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(emailPayload)
      });
      if (!emailResult || emailResult.success !== true) {
        var deliveryError = new Error(emailResult && emailResult.error ? emailResult.error : "The email service did not confirm delivery.");
        deliveryError.httpStatus = 400;
        throw deliveryError;
      }
      emailSent = true;

      try {
        await refreshQuoteState();
        renderActions();
      } catch (refreshError) {
        button.disabled = true;
        button.textContent = "Sent - refresh workspace";
        notify("The proposal email was sent successfully to " + issued.recipient_email + ". The dashboard could not refresh, so reload the Quotes workspace to confirm its status. Do not send it again.");
        return;
      }
      notify("Proposal " + String(issued.quote_number || "") + " sent to " + issued.recipient_email + ". The quotation is now awaiting the client's response.");
    } catch (error) {
      var recoveryMessage = "";
      var deliveryOutcomeUnknown = emailSent ||
        (emailSendAttempted && (!error || !Number.isFinite(Number(error.httpStatus)) || Number(error.httpStatus) >= 500));

      if (issued && issued.review_link_id && !deliveryOutcomeUnknown) {
        try {
          await rpc("admin_revoke_swayphics_quote_review", {
            p_review_link_id: issued.review_link_id,
            p_reason: "Proposal email delivery failed before a successful send was confirmed."
          });
          await refreshQuoteState();
          renderActions();
          recoveryMessage = " The review link was revoked and the quotation was returned to draft.";
        } catch (revokeError) {
          recoveryMessage = " The send failed, but automatic revocation could not be confirmed. Check this quote's status before retrying.";
        }
      } else if (issued && issued.review_link_id) {
        try {
          await refreshQuoteState();
          renderActions();
        } catch (refreshError) {
          // Keep the link active when delivery is uncertain; never invalidate a link that may already be in the recipient's inbox.
        }
        button.disabled = true;
        button.textContent = "Check delivery status";
        recoveryMessage = " Email delivery could not be confirmed. The review link remains active. Check Swayphics Mail and the quote status before retrying or revoking the link.";
      } else {
        button.disabled = false;
        button.textContent = originalText;
      }
      notify((error && error.message ? error.message : "The proposal could not be sent.") + recoveryMessage);
    }
  }

  async function revokeReviewLink(quoteId, link, button) {
    if (!link || !link.id) return;
    var originalText = button.textContent;
    if (!window.confirm("Revoke this proposal review link? The client will no longer be able to open it, and the quote will return to draft.")) return;
    button.disabled = true;
    button.textContent = "Revoking...";
    try {
      var result = await rpc("admin_revoke_swayphics_quote_review", {
        p_review_link_id: link.id,
        p_reason: "Revoked by a Swayphics administrator."
      });
      if (!result || result.success !== true) {
        throw new Error(result && result.message ? result.message : "The review link could not be revoked.");
      }
      await refreshQuoteState();
      renderActions();
      notify("The proposal review link has been revoked. The quote is back in draft and can be revised before sending again.");
    } catch (error) {
      button.disabled = false;
      button.textContent = originalText;
      notify(error && error.message ? error.message : "Unable to revoke this review link.");
    }
  }

  function showResponse(response, quote) {
    var date = response.submitted_at ? new Date(response.submitted_at).toLocaleString("en-ZA") : "Date not recorded";
    var decision = response.decision === "accepted" ? "ACCEPTED" : "DECLINED";
    var message = [
      "Quote: " + String(quote.quote_number || "Quotation"),
      "Decision: " + decision,
      "Name: " + String(response.respondent_name || "Not supplied"),
      "Email: " + String(response.respondent_email || "Not supplied"),
      "Submitted: " + date,
      response.message ? "Message: " + response.message : "Message: None"
    ].join("\n\n");
    notify(message);
  }

  async function start() {
    try {
      if (window.swayphicsAdminSessionReady) {
        await window.swayphicsAdminSessionReady;
      }
      if (!adminToken()) return;
      try {
        await refreshQuoteState();
      } catch (loadError) {
        console.warn("Proposal quote state could not be loaded yet:", loadError);
      }
      renderActions();
      observer = new MutationObserver(scheduleRender);
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("focus", function () {
        refreshQuoteState().then(renderActions).catch(function () {});
      });
    } catch (error) {
      // A temporarily unavailable admin table must not interrupt dashboard use.
      console.warn("Proposal delivery actions are temporarily unavailable:", error);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();