"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const analyticsSource = fs.readFileSync("insights/analytics.js", "utf8");
const presenceSource = fs.readFileSync("insights/business-presence-check.js", "utf8");
const experienceSource = fs.readFileSync("insights/experience.js", "utf8");

function makeStorage(initial) {
  const values = new Map(Object.entries(initial || {}));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

function makeButton() {
  const listeners = {};
  return {
    listeners,
    addEventListener(type, handler) { listeners[type] = handler; },
    click(event) { if (listeners.click) return listeners.click(event || { preventDefault() {} }); }
  };
}

function createAnalyticsBrowser(initialConsent) {
  const appendedScripts = [];
  const fetchCalls = [];
  const cookieWrites = [];
  const localStorage = makeStorage(initialConsent ? { swayphics_cookie_consent: initialConsent } : {});
  const sessionStorage = makeStorage();
  const banner = { hidden: true, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
  const accept = makeButton();
  const reject = makeButton();
  const preferences = makeButton();
  let cookieString = "_ga=GA1.2.123.456; _gid=GA1.2.987.654; essential=1";

  const document = {
    getElementById(id) {
      return {
        "insights-cookie-banner": banner,
        "insights-cookie-accept": accept,
        "insights-cookie-reject": reject,
        "insights-cookie-preferences": preferences
      }[id] || null;
    },
    createElement(name) { return { tagName: String(name).toUpperCase() }; },
    head: { appendChild(script) { appendedScripts.push(script); } },
    get cookie() { return cookieString; },
    set cookie(value) {
      const write = String(value);
      cookieWrites.push(write);
      const pair = write.split(";")[0].trim();
      const separator = pair.indexOf("=");
      if (separator < 1) return;

      const name = pair.slice(0, separator);
      const deleting = /;\s*Max-Age=0(?:;|$)/i.test(write);
      const retained = cookieString.split(";").map(item => item.trim()).filter(Boolean)
        .filter(item => item.split("=")[0] !== name);
      if (!deleting) retained.push(pair);
      cookieString = retained.join("; ");
    }
  };

  const window = {
    localStorage,
    sessionStorage,
    crypto: { randomUUID() { return "11111111-1111-4111-8111-111111111111"; } },
    location: { hostname: "insights.swayphics.co.za", protocol: "https:", pathname: "/insights/sample-article/" },
    fetch(url, init) {
      fetchCalls.push({ url, init });
      return Promise.resolve({ ok: true, status: 201 });
    }
  };

  vm.runInNewContext(analyticsSource, { window, document, console });
  return { window, document, banner, accept, reject, preferences, appendedScripts, fetchCalls, cookieWrites, localStorage };
}

function makeElement(tag) {
  const children = [];
  let ownText = "";
  return {
    tag,
    children,
    appendChild(child) { children.push(child); },
    get textContent() {
      return ownText + children.map(child => child.textContent || "").join("");
    },
    set textContent(value) {
      ownText = String(value);
      children.length = 0;
    }
  };
}

async function run() {
  // Analytics tags are not loaded until the visitor actively accepts.
  {
    const browser = createAnalyticsBrowser(null);
    assert.equal(browser.banner.hidden, false);
    assert.equal(browser.appendedScripts.length, 0);
    assert.equal(browser.window.swayphicsInsightsTrack("insights_test_event"), false);

    browser.accept.click();
    assert.equal(browser.document.cookie.includes("swayphics_cookie_consent=accepted"), true);
    assert.equal(browser.localStorage.getItem("swayphics_cookie_consent"), null);
    assert.ok(browser.cookieWrites.some(value =>
      /^swayphics_cookie_consent=accepted/.test(value) &&
      /Domain=swayphics\\.co\\.za/i.test(value) &&
      /; Secure/i.test(value) &&
      /SameSite=Lax/i.test(value) &&
      /Path=\\//i.test(value) &&
      /Max-Age=31536000/i.test(value)
    ), "Insights must write the shared secure parent-domain consent cookie.");
    assert.equal(browser.banner.hidden, true);
    assert.equal(browser.appendedScripts.length, 1);
    assert.match(browser.appendedScripts[0].src, /googletagmanager\.com\/gtag\/js\?id=G-YNVEVHGFTZ/);
    assert.equal(browser.window.swayphicsInsightsTrack("insights_test_event", { page_group: "article" }), true);
    assert.ok(browser.window.dataLayer.some(args => args[0] === "event" && args[1] === "insights_test_event"));
    assert.equal(browser.fetchCalls.length, 1);
    const consentPayload = JSON.parse(browser.fetchCalls[0].init.body);
    assert.equal(consentPayload.event_type, "accepted");
    assert.equal(consentPayload.analytics_consent, true);
    assert.equal(consentPayload.page_path, "/insights/sample-article/");

    browser.reject.click();
    assert.equal(browser.document.cookie.includes("swayphics_cookie_consent=rejected"), true);
    assert.equal(browser.localStorage.getItem("swayphics_cookie_consent"), null);
    assert.equal(browser.window["ga-disable-G-YNVEVHGFTZ"], true);
    assert.equal(browser.window.swayphicsInsightsTrack("insights_after_reject"), false);
    assert.ok(browser.window.dataLayer.some(args =>
      args[0] === "consent" && args[1] === "update" && args[2].analytics_storage === "denied"
    ));
    assert.ok(browser.cookieWrites.some(value => /^_ga=;/.test(value)));
  }

  // An existing accepted preference is reused across the public site and Insights.
  {
    const browser = createAnalyticsBrowser("accepted");
    assert.equal(browser.banner.hidden, true);
    assert.equal(browser.appendedScripts.length, 1);
    assert.equal(browser.window.swayphicsInsightsTrack("insights_return_visit"), true);
    assert.equal(browser.fetchCalls.length, 0);
  }

  // An existing rejection remains respected and does not load GA.
  {
    const browser = createAnalyticsBrowser("rejected");
    assert.equal(browser.banner.hidden, true);
    assert.equal(browser.appendedScripts.length, 0);
    assert.equal(browser.window["ga-disable-G-YNVEVHGFTZ"], true);
    assert.equal(browser.window.swayphicsInsightsTrack("insights_opt_out"), false);
  }

  // The footer preference control can reopen the banner and change a previous rejection.
  {
    const browser = createAnalyticsBrowser("rejected");
    browser.preferences.click({ preventDefault() {} });
    assert.equal(browser.banner.hidden, false);
    browser.accept.click();
    assert.equal(browser.document.cookie.includes("swayphics_cookie_consent=accepted"), true);
    assert.equal(browser.localStorage.getItem("swayphics_cookie_consent"), null);
    assert.equal(browser.appendedScripts.length, 1);
    const changed = JSON.parse(browser.fetchCalls[0].init.body);
    assert.equal(changed.event_type, "changed");
    assert.equal(changed.source, "preferences");
  }

  // The self-check returns an action plan and records only broad categories, not raw answers.
  {
    const categories = [
      ["google_profile", 2],
      ["website_clarity", 1],
      ["mobile_experience", 2],
      ["contact_path", 0],
      ["brand_consistency", 2],
      ["customer_reviews", 0],
      ["enquiry_response", 1],
      ["conversion_step", 2]
    ];
    const groups = categories.map(([category, value]) => ({
      getAttribute(name) {
        return {
          "data-check-category": category,
          "data-action": "Improve " + category.replace(/_/g, " ") + ".",
          "data-guide": "/insights/"
        }[name] || "";
      },
      querySelector() { return { value: String(value) }; }
    }));
    const handlers = {};
    const form = {
      listeners: handlers,
      querySelectorAll() { return groups; },
      reportValidity() { return true; },
      addEventListener(type, handler) { handlers[type] = handler; },
      reset() { this.wasReset = true; },
      scrollIntoView() { this.wasScrolled = true; }
    };
    const result = { hidden: true, scrollIntoView() { this.wasScrolled = true; } };
    const scoreHeading = { textContent: "" };
    const scoreText = { textContent: "" };
    const actionList = {
      children: [],
      replaceChildren() { this.children = []; },
      appendChild(item) { this.children.push(item); }
    };
    const copyButton = makeButton();
    const resetButton = makeButton();
    const status = { textContent: "" };
    const nodes = {
      "business-presence-form": form,
      "presence-result": result,
      "presence-score-heading": scoreHeading,
      "presence-score-text": scoreText,
      "presence-actions": actionList,
      "presence-copy": copyButton,
      "presence-reset": resetButton,
      "presence-status": status
    };
    const document = {
      getElementById(id) { return nodes[id] || null; },
      createElement(tag) { return makeElement(tag); }
    };
    const events = [];
    const copied = [];
    const window = {
      swayphicsInsightsTrack(name, params) { events.push({ name, params }); },
      matchMedia() { return { matches: true }; }
    };
    const navigator = { clipboard: { async writeText(value) { copied.push(value); } } };

    vm.runInNewContext(presenceSource, { window, document, navigator });
    handlers.submit({ preventDefault() {} });

    assert.equal(result.hidden, false);
    assert.equal(scoreHeading.textContent, "Make the path to choosing you clearer");
    assert.ok(scoreText.textContent.includes("10 out of 16"));
    assert.equal(actionList.children.length, 4);
    assert.equal(events.length, 1);
    assert.equal(events[0].name, "business_presence_check_complete");
    assert.equal(events[0].params.result_band, "improve");
    assert.equal(events[0].params.improvement_areas, "website_clarity,contact_path,customer_reviews,enquiry_response");
    assert.ok(status.textContent.includes("Your answers stay in this browser"));
    assert.equal(result.wasScrolled, true);

    await copyButton.click();
    assert.equal(copied.length, 1);
    assert.ok(copied[0].includes("Result: 10 / 16"));

    resetButton.click();
    assert.equal(form.wasReset, true);
    assert.equal(result.hidden, true);
    assert.equal(status.textContent, "Your answers have been cleared.");
  }

  // Internal article search only sends broad topic categories, never the raw search text.
  {
    const listeners = {};
    const search = {
      value: "",
      addEventListener(type, handler) { listeners[type] = handler; }
    };
    const cards = [
      { hidden: false, textContent: "Google Business Profile", getAttribute() { return "google business profile maps visibility"; } },
      { hidden: false, textContent: "Small business website", getAttribute() { return "website web pages mobile"; } }
    ];
    const resultCount = { textContent: "" };
    const emptyState = { hidden: true };
    const nodes = {
      "insights-search": search,
      "insights-search-count": resultCount,
      "insights-search-empty": emptyState
    };
    const document = {
      body: { getAttribute() { return null; } },
      getElementById(id) { return nodes[id] || null; },
      querySelectorAll(selector) { return selector === "[data-insights-card]" ? cards : []; },
      querySelector() { return null; },
      addEventListener() {}
    };
    const events = [];
    const window = {
      swayphicsInsightsTrack(name, params) { events.push({ name, params }); },
      addEventListener() {},
      setInterval() { return 1; },
      requestAnimationFrame(callback) { callback(); },
      location: { href: "https://swayphics.co.za/insights/" }
    };
    vm.runInNewContext(experienceSource, { window, document, navigator: {} });

    search.value = "Google";
    listeners.input();
    assert.equal(cards[0].hidden, false);
    assert.equal(cards[1].hidden, true);
    assert.equal(resultCount.textContent, "1 result");
    assert.equal(emptyState.hidden, true);
    listeners.change();
    assert.equal(events.length, 1);
    assert.equal(events[0].name, "insights_internal_search");
    assert.deepEqual({ ...events[0].params }, {
      topic_category: "google_visibility",
      result_count: 1,
      results_found: true
    });
    assert.equal(Object.values(events[0].params).includes("Google"), false);

    search.value = "marketing plan price";
    listeners.input();
    assert.equal(resultCount.textContent, "0 results");
    assert.equal(emptyState.hidden, false);
    listeners.change();
    assert.equal(events.length, 2);
    assert.deepEqual({ ...events[1].params }, {
      topic_category: "marketing_growth",
      result_count: 0,
      results_found: false
    });
  }

  assert.doesNotMatch(presenceSource, /fetch\s*\(/, "the self-check must not submit individual answers");
  console.log("Insights consent and interactive tool tests passed (5 scenarios).");
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
