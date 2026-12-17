/**
 * Shared public InnerMe launcher for Swayphics Insights and Booking.
 *
 * Sends only the visitor's current message, a bounded in-page transcript,
 * and an allowlisted navigation context. It never serialises page/article
 * bodies, booking form values, customer records, or authentication tokens.
 */
(function () {
  "use strict";

  if (window.__swayphicsInnerMeWidgetLoaded) return;
  window.__swayphicsInnerMeWidgetLoaded = true;

  var SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  var SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  var API_URL = SUPABASE_URL + "/functions/v1/swayphics-ai";
  var SESSION_KEY = "swayphics_innerme_session";
  var MAX_MESSAGE_LENGTH = 1400;
  var MAX_HISTORY_ITEMS = 8;

  function createSessionId() {
    var bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (byte) {
      return byte.toString(16).padStart(2, "0");
    }).join("");
  }

  function getSessionId() {
    try {
      var stored = window.localStorage.getItem(SESSION_KEY);
      if (stored && stored.length >= 16 && stored.length <= 200) return stored;
      var created = createSessionId();
      window.localStorage.setItem(SESSION_KEY, created);
      return created;
    } catch (_error) {
      // Storage may be blocked. Keep a page-scoped token without persisting it.
      return createSessionId();
    }
  }

  function getContext() {
    var hostname = window.location.hostname.toLowerCase();
    var surface = hostname === "booking.swayphics.co.za" ? "booking" : "insights";
    var slug = document.body.getAttribute("data-article-slug") || "";
    var fboOpportunityId = document.body.getAttribute("data-fbo-opportunity-id") || "";
    var pageType = surface === "booking"
      ? "booking"
      : fboOpportunityId
      ? "fbo"
      : slug && /funding|grant|loan/i.test(slug)
      ? "fbo"
      : slug
      ? "article"
      : document.body.getAttribute("data-insights-page-type") === "fbo"
      ? "fbo"
      : document.body.getAttribute("data-insights-page-type") === "tool"
      ? "other"
      : document.body.classList.contains("insights-site")
      ? "landing"
      : "other";

    var context = {
      surface: surface,
      task: surface === "booking" ? "booking_assistance" : "general_chat",
      page: {
        type: pageType,
        path: window.location.pathname
      }
    };

    if (fboOpportunityId) {
      context.task = "funding_discovery";
      context.resource = {
        type: "fbo_opportunity",
        id: fboOpportunityId
      };
    } else if (slug) {
      context.resource = {
        type: "article",
        id: slug
      };
    }

    return context;
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function mount() {
    if (!document.body || document.getElementById("swayphics-innerme-widget")) return;

    var surface = window.location.hostname.toLowerCase() === "booking.swayphics.co.za"
      ? "booking"
      : "insights";
    if (surface === "insights" && !document.body.classList.contains("insights-site")) return;
    if (surface === "booking" && !document.getElementById("booking-form")) return;

    var shell = element("section", "sway-innerme");
    shell.id = "swayphics-innerme-widget";
    shell.setAttribute("aria-label", "InnerMe assistant");

    var launcher = element("button", "sway-innerme__launcher", "Ask InnerMe");
    launcher.type = "button";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "sway-innerme-panel");

    var panel = element("section", "sway-innerme__panel");
    panel.id = "sway-innerme-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-labelledby", "sway-innerme-title");

    var header = element("header", "sway-innerme__header");
    var titleWrap = element("div", "sway-innerme__heading");
    var title = element("h2", "", "InnerMe");
    title.id = "sway-innerme-title";
    var subtitle = element(
      "p",
      "",
      surface === "booking"
        ? "Need help choosing an appointment? Ask a question."
        : "Explore a business question or the topic you're working through."
    );
    titleWrap.appendChild(title);
    titleWrap.appendChild(subtitle);

    var close = element("button", "sway-innerme__close", "Close");
    close.type = "button";
    close.setAttribute("aria-label", "Close InnerMe");

    header.appendChild(titleWrap);
    header.appendChild(close);

    var log = element("div", "sway-innerme__messages");
    log.setAttribute("role", "log");
    log.setAttribute("aria-live", "polite");
    log.setAttribute("aria-relevant", "additions text");
    log.setAttribute("aria-label", "Conversation");

    var welcome = element(
      "p",
      "sway-innerme__welcome",
      surface === "booking"
        ? "I can explain the appointment options and booking steps. Live availability is checked in the booking form."
        : "I can help you think through your business question. Page details are used only as navigation context."
    );
    log.appendChild(welcome);

    var status = element("p", "sway-innerme__status", "");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    var form = element("form", "sway-innerme__form");
    var input = element("textarea", "sway-innerme__input");
    input.name = "message";
    input.rows = 2;
    input.maxLength = MAX_MESSAGE_LENGTH;
    input.required = true;
    input.setAttribute("aria-label", "Your message");
    input.setAttribute("placeholder", "Write your question...");
    var actions = element("div", "sway-innerme__actions");
    var note = element("p", "sway-innerme__privacy", "Messages stay in this page session and are not saved as chat history.");
    var send = element("button", "sway-innerme__send", "Send");
    send.type = "submit";
    actions.appendChild(note);
    actions.appendChild(send);
    form.appendChild(input);
    form.appendChild(actions);

    panel.appendChild(header);
    panel.appendChild(log);
    panel.appendChild(status);
    panel.appendChild(form);
    shell.appendChild(panel);
    shell.appendChild(launcher);
    document.body.appendChild(shell);

    var transcript = [];
    var busy = false;

    function setOpen(open) {
      panel.hidden = !open;
      launcher.setAttribute("aria-expanded", String(open));
      launcher.textContent = open ? "Close InnerMe" : "Ask InnerMe";
      if (open) input.focus();
      else launcher.focus();
    }

    function addMessage(role, content) {
      var message = element(
        "div",
        "sway-innerme__message sway-innerme__message--" + role
      );
      var label = element("span", "sway-innerme__message-label", role === "user" ? "You" : "InnerMe");
      var text = element("p", "", content);
      message.appendChild(label);
      message.appendChild(text);
      log.appendChild(message);
      log.scrollTop = log.scrollHeight;
    }

    function setBusy(value) {
      busy = value;
      send.disabled = value;
      input.disabled = value;
      send.textContent = value ? "Sending..." : "Send";
    }

    launcher.addEventListener("click", function () {
      setOpen(panel.hidden);
    });
    close.addEventListener("click", function () {
      setOpen(false);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !panel.hidden) setOpen(false);
    });

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      if (busy) return;

      var messageText = input.value.trim();
      if (!messageText) {
        input.focus();
        return;
      }
      if (messageText.length > MAX_MESSAGE_LENGTH) {
        status.textContent = "Please keep your message under 1,400 characters.";
        return;
      }

      var previousHistory = transcript.slice(-MAX_HISTORY_ITEMS);
      transcript.push({ role: "user", content: messageText });
      addMessage("user", messageText);
      input.value = "";
      status.textContent = "InnerMe is preparing a response.";
      setBusy(true);

      var controller = new AbortController();
      var timeout = window.setTimeout(function () {
        controller.abort();
      }, 45000);

      try {
        var response = await window.fetch(API_URL, {
          method: "POST",
          cache: "no-store",
          headers: {
            "apikey": SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
            "x-innerme-session": getSessionId()
          },
          body: JSON.stringify({
            action: "public_chat",
            message: messageText,
            history: previousHistory,
            context: getContext()
          }),
          signal: controller.signal
        });

        var payload = await response.json().catch(function () { return null; });
        if (!response.ok) {
          if (response.status === 429) {
            throw new Error("You've reached the message limit for now. Please try again later.");
          }
          if (response.status === 503) {
            throw new Error("InnerMe is temporarily unavailable. Please try again later.");
          }
          throw new Error("InnerMe could not complete that request. Please try again.");
        }

        var answer = payload && typeof payload.answer === "string"
          ? payload.answer.trim()
          : "";
        if (!answer) throw new Error("InnerMe returned an empty response. Please try again.");

        transcript.push({ role: "assistant", content: answer });
        addMessage("assistant", answer);
        status.textContent = "";
      } catch (error) {
        status.textContent = error && error.name === "AbortError"
          ? "That request took too long. Please try again."
          : error && error.message
          ? error.message
          : "InnerMe is temporarily unavailable. Please try again.";
      } finally {
        window.clearTimeout(timeout);
        setBusy(false);
        input.focus();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();
