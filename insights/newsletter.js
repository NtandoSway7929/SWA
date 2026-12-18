(function () {
  "use strict";

  var ENDPOINT =
    "https://sqifhribgsqfaxgtobsa.supabase.co/functions/v1/swayphics-newsletter";
  var PUBLISHABLE_KEY =
    "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  var CONSENT =
    "I agree to receive The Swayphics Edit by email. I understand that I can unsubscribe at any time.";
  var SOURCE = document.body &&
    document.body.classList.contains("insights-site")
    ? "insights"
    : "homepage";

  function setMessage(node, message, isError) {
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("is-error", Boolean(isError));
    node.setAttribute("role", isError ? "alert" : "status");
    node.setAttribute("aria-live", isError ? "assertive" : "polite");
  }

  function call(payload) {
    return fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": PUBLISHABLE_KEY
      },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () {
        return {};
      }).then(function (body) {
        if (!response.ok) {
          var error = new Error(
            body.error || "We couldn't complete that request. Please try again."
          );
          error.status = response.status;
          error.retryAfter = response.headers.get("Retry-After");
          throw error;
        }
        return body;
      });
    });
  }

  function bindForm(form) {
    if (form.dataset.newsletterBound) return;
    form.dataset.newsletterBound = "1";

    form.addEventListener("submit", function (event) {
      event.preventDefault();

      var email = form.querySelector('[name="email"]');
      var consent = form.querySelector('[name="consent"]');
      var honeypot = form.querySelector('[name="website"]');
      var button = form.querySelector('button[type="submit"]');
      var status = form.querySelector("[data-newsletter-status]");

      if (!email || !email.checkValidity()) {
        if (email) email.reportValidity();
        setMessage(status, "Please enter a valid email address.", true);
        return;
      }

      if (!consent || !consent.checked) {
        setMessage(
          status,
          "Please confirm that you agree to receive the newsletter.",
          true
        );
        if (consent) consent.focus();
        return;
      }

      if (button) button.disabled = true;
      setMessage(status, "Submitting your request…", false);

      call({
        action: "subscribe",
        email: email.value.trim(),
        consent: true,
        consent_text: CONSENT,
        source: form.dataset.source || SOURCE,
        source_path: form.dataset.sourcePath || window.location.pathname,
        website: honeypot ? honeypot.value : ""
      }).then(function (result) {
        form.reset();
        setMessage(
          status,
          result.message ||
            "Please check your inbox and confirm your subscription.",
          false
        );
      }).catch(function (error) {
        var message = error.message;
        if (error.status === 429 && error.retryAfter) {
          message += " You can try again in " + error.retryAfter + " seconds.";
        }
        setMessage(status, message, true);
      }).finally(function () {
        if (button) button.disabled = false;
      });
    });
  }

  function insertArticleForm() {
    var article = document.querySelector(".article-content");
    if (!article || document.querySelector("[data-newsletter-form]")) return;

    var section = document.createElement("section");
    section.className = "newsletter-signup newsletter-article";
    section.innerHTML =
      '<div class="newsletter-signup-inner">' +
        '<p class="newsletter-eyebrow">THE SWAYPHICS EDIT</p>' +
        '<h2>Keep good ideas in circulation.</h2>' +
        '<p class="newsletter-intro">Receive a thoughtful monthly selection of practical business guidance, creative insights and digital perspectives from Swayphics.</p>' +
        '<form class="newsletter-form" data-newsletter-form data-source="article" novalidate>' +
          '<div class="newsletter-fields">' +
            '<label class="newsletter-email-label" for="newsletter-article-email">Email address</label>' +
            '<div class="newsletter-input-row">' +
              '<input id="newsletter-article-email" name="email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required>' +
              '<button type="submit">Subscribe</button>' +
            '</div>' +
          '</div>' +
          '<div class="newsletter-consent">' +
            '<input id="newsletter-article-consent" name="consent" type="checkbox" required>' +
            '<label for="newsletter-article-consent">I agree to receive The Swayphics Edit by email. I can unsubscribe at any time. Read the <a href="/privacy-policy/">Privacy Policy</a>.</label>' +
          '</div>' +
          '<div class="newsletter-honeypot" aria-hidden="true"><label>Leave empty<input name="website" tabindex="-1" autocomplete="off"></label></div>' +
          '<p class="newsletter-status" data-newsletter-status role="status" aria-live="polite"></p>' +
          '<p class="newsletter-note">Free to join. Sent monthly.</p>' +
        '</form>' +
      '</div>';

    var community = document.querySelector(".insights-community");
    if (community && community.parentNode) {
      community.parentNode.insertBefore(section, community);
    } else {
      article.insertAdjacentElement("afterend", section);
    }

    var articleForm = section.querySelector("form");
    articleForm.dataset.sourcePath = window.location.pathname;
    bindForm(articleForm);
  }

  function addFooterLink() {
    var nav = document.querySelector(".insights-footer .footer-links");
    if (!nav || nav.querySelector('a[href="https://insights.swayphics.co.za/#newsletter"]')) {
      return;
    }
    var link = document.createElement("a");
    link.href = "https://insights.swayphics.co.za/#newsletter";
    link.textContent = "The Swayphics Edit";
    nav.insertBefore(link, nav.firstChild);
  }

  function showConfirmation() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("newsletter_action") !== "confirm") return;

    var main = document.querySelector("main");
    if (!main) return;

    var token = params.get("token") || "";
    var section = document.createElement("section");
    section.className = "newsletter-confirm-panel";
    section.setAttribute("aria-labelledby", "newsletter-confirm-title");
    section.innerHTML =
      '<h1 id="newsletter-confirm-title">Confirm your subscription.</h1>' +
      '<p class="newsletter-intro">Choose below to confirm that you want to receive The Swayphics Edit by email. Opening this page alone does not activate the subscription.</p>' +
      '<button class="newsletter-confirm-button" type="button">Confirm subscription</button>' +
      '<p class="newsletter-status" data-newsletter-status role="status" aria-live="polite"></p>';
    main.insertBefore(section, main.firstChild);

    var button = section.querySelector("button");
    var status = section.querySelector("[data-newsletter-status]");
    if (!token) {
      button.disabled = true;
      setMessage(
        status,
        "This confirmation link is incomplete. Return to Swayphics Insights to request another email.",
        true
      );
      return;
    }

    button.addEventListener("click", function () {
      button.disabled = true;
      setMessage(status, "Confirming your subscription…", false);

      call({ action: "confirm", token: token }).then(function (result) {
        button.hidden = true;
        setMessage(
          status,
          result.message || "Your subscription is confirmed.",
          false
        );
        params.delete("newsletter_action");
        params.delete("token");
        var cleanUrl = window.location.pathname +
          (params.toString() ? "?" + params.toString() : "") +
          window.location.hash;
        window.history.replaceState({}, "", cleanUrl);
      }).catch(function (error) {
        setMessage(status, error.message, true);
        button.disabled = false;
      });
    });
  }

  function showUnsubscribe() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("newsletter_action") !== "unsubscribe") return;

    var main = document.querySelector("main");
    if (!main) return;

    var token = params.get("token") || "";
    var section = document.createElement("section");
    section.className = "newsletter-unsubscribe-panel";
    section.innerHTML =
      '<h1>Manage your subscription.</h1>' +
      '<p class="newsletter-intro">Confirm below if you no longer want to receive The Swayphics Edit.</p>' +
      '<button class="newsletter-unsubscribe-button" type="button">Confirm unsubscribe</button>' +
      '<p class="newsletter-status" role="status" aria-live="polite"></p>';
    main.insertBefore(section, main.firstChild);

    var button = section.querySelector("button");
    var status = section.querySelector(".newsletter-status");
    if (!token) {
      button.disabled = true;
      setMessage(
        status,
        "This unsubscribe link is incomplete. Please contact info@swayphics.co.za.",
        true
      );
      return;
    }

    button.addEventListener("click", function () {
      button.disabled = true;
      setMessage(status, "Updating your subscription…", false);
      call({ action: "unsubscribe", token: token }).then(function (result) {
        setMessage(status, result.message, false);
        button.hidden = true;
        params.delete("token");
        params.delete("newsletter_action");
        var cleanUrl = window.location.pathname +
          (params.toString() ? "?" + params.toString() : "") +
          window.location.hash;
        window.history.replaceState({}, "", cleanUrl);
      }).catch(function (error) {
        setMessage(status, error.message, true);
        button.disabled = false;
      });
    });
  }

  function init() {
    document.querySelectorAll("[data-newsletter-form]").forEach(bindForm);
    insertArticleForm();
    addFooterLink();
    showConfirmation();
    showUnsubscribe();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
