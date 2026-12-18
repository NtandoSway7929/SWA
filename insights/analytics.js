(function () {
  "use strict";

  var CONSENT_KEY = "swayphics_cookie_consent";
  var CONSENT_COOKIE_MAX_AGE = 31536000;
  var SESSION_KEY = "swayphics_cookie_analytics_session";
  var POLICY_VERSION = "2026-12-18";
  var GA_MEASUREMENT_ID = "G-YNVEVHGFTZ";
  var SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  var SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";

  var banner = document.getElementById("insights-cookie-banner");
  var acceptButton = document.getElementById("insights-cookie-accept");
  var rejectButton = document.getElementById("insights-cookie-reject");
  var preferenceButton = document.getElementById("insights-cookie-preferences");
  if (!banner || !acceptButton || !rejectButton) return;

  var selectionSource = "banner";
  var analyticsAllowed = false;

  function readSharedConsentCookie() {
    try {
      var prefix = CONSENT_KEY + "=";
      var entry = String(document.cookie || "").split(";").map(function (item) {
        return item.trim();
      }).find(function (item) {
        return item.indexOf(prefix) === 0;
      });
      if (!entry) return null;
      var value = decodeURIComponent(entry.slice(prefix.length));
      return value === "accepted" || value === "rejected" ? value : null;
    } catch (error) {
      return null;
    }
  }

  function writeSharedConsentCookie(value) {
    if (value !== "accepted" && value !== "rejected") return false;

    var hostname = String(window.location && window.location.hostname || "").toLowerCase();
    var isSwayphicsDomain = hostname === "swayphics.co.za" || hostname.endsWith(".swayphics.co.za");
    var domainAttribute = isSwayphicsDomain ? "; Domain=swayphics.co.za" : "";
    var secureAttribute = window.location && window.location.protocol === "https:" ? "; Secure" : "";

    try {
      document.cookie = CONSENT_KEY + "=" + encodeURIComponent(value) +
        "; Path=/; Max-Age=" + CONSENT_COOKIE_MAX_AGE +
        "; SameSite=Lax" + domainAttribute + secureAttribute;
      return readSharedConsentCookie() === value;
    } catch (error) {
      console.warn("The shared Insights consent preference could not be saved.", error);
      return false;
    }
  }

  function getConsent() {
    var sharedValue = readSharedConsentCookie();
    if (sharedValue) return sharedValue;

    try {
      var legacyValue = window.localStorage.getItem(CONSENT_KEY);
      if (legacyValue === "accepted" || legacyValue === "rejected") {
        var migrated = writeSharedConsentCookie(legacyValue);
        if (migrated) window.localStorage.removeItem(CONSENT_KEY);
        return legacyValue;
      }
    } catch (error) {
      return null;
    }

    return null;
  }

  function getSessionId() {
    try {
      var sessionId = window.sessionStorage.getItem(SESSION_KEY);
      if (!sessionId && window.crypto && typeof window.crypto.randomUUID === "function") {
        sessionId = window.crypto.randomUUID();
        window.sessionStorage.setItem(SESSION_KEY, sessionId);
      }
      return sessionId || "";
    } catch (error) {
      return "";
    }
  }

  function recordConsent(value, previousValue, source) {
    var sessionId = getSessionId();
    if (!sessionId || previousValue === value) return;

    var eventType = value;
    if (previousValue) {
      eventType = previousValue === "accepted" && value === "rejected" ? "withdrawn" : "changed";
    }

    var payload = {
      session_id: sessionId,
      event_type: eventType,
      analytics_consent: value === "accepted",
      source: source === "preferences" ? "preferences" : "banner",
      policy_version: POLICY_VERSION,
      page_path: String(window.location.pathname || "/").slice(0, 240)
    };

    window.fetch(SUPABASE_URL + "/rest/v1/swayphics_cookie_consent_events", {
      method: "POST",
      headers: {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": "Bearer " + SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
        "Prefer": "return=minimal"
      },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(function (error) {
      console.warn("Insights consent metadata could not be recorded.", error);
    });
  }

  function clearAnalyticsCookies() {
    var names = String(document.cookie || "").split(";").map(function (item) {
      return item.trim().split("=")[0];
    }).filter(function (name) {
      return /^_ga(?:_|$)|^_gid$|^_gat(?:_|$)/i.test(name);
    });

    names.forEach(function (name) {
      ["", "swayphics.co.za", ".swayphics.co.za"].forEach(function (domain) {
        document.cookie = name + "=; Max-Age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" +
          (domain ? "; domain=" + domain : "") + "; SameSite=Lax";
      });
    });
  }

  function disableAnalytics() {
    analyticsAllowed = false;
    window["ga-disable-" + GA_MEASUREMENT_ID] = true;
    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", { analytics_storage: "denied" });
    }
    clearAnalyticsCookies();
  }

  function loadAnalytics() {
    if (analyticsAllowed && window.swayphicsAnalyticsLoaded) return;
    analyticsAllowed = true;
    window["ga-disable-" + GA_MEASUREMENT_ID] = false;

    if (window.swayphicsAnalyticsLoaded) {
      if (typeof window.gtag === "function") {
        window.gtag("consent", "update", { analytics_storage: "granted" });
      }
      return;
    }

    window.swayphicsAnalyticsLoaded = true;
    window.dataLayer = window.dataLayer || [];
    function gtag() {
      window.dataLayer.push(arguments);
    }
    window.gtag = gtag;
    gtag("consent", "default", { analytics_storage: "denied" });
    gtag("consent", "update", { analytics_storage: "granted" });
    gtag("js", new Date());
    gtag("config", GA_MEASUREMENT_ID);

    var script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_MEASUREMENT_ID);
    document.head.appendChild(script);
  }

  window.swayphicsInsightsTrack = function (eventName, parameters) {
    if (!analyticsAllowed || typeof window.gtag !== "function") return false;
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(String(eventName || ""))) return false;
    window.gtag("event", eventName, parameters || {});
    return true;
  };

  function openBanner(source) {
    selectionSource = source === "preferences" ? "preferences" : "banner";
    banner.hidden = false;
    banner.setAttribute("aria-hidden", "false");
  }

  function closeBanner() {
    banner.hidden = true;
    banner.setAttribute("aria-hidden", "true");
  }

  function setConsent(value, source) {
    var previousValue = getConsent();
    var sharedPreferenceStored = writeSharedConsentCookie(value);
    try {
      if (sharedPreferenceStored) window.localStorage.removeItem(CONSENT_KEY);
      else window.localStorage.setItem(CONSENT_KEY, value);
    } catch (error) {
      console.warn("The local Insights consent fallback could not be stored.", error);
    }
    recordConsent(value, previousValue, source || selectionSource);
    if (value === "accepted") loadAnalytics();
    else disableAnalytics();
    closeBanner();
  }

  acceptButton.addEventListener("click", function () {
    setConsent("accepted", selectionSource);
  });
  rejectButton.addEventListener("click", function () {
    setConsent("rejected", selectionSource);
  });
  if (preferenceButton) {
    preferenceButton.addEventListener("click", function (event) {
      event.preventDefault();
      openBanner("preferences");
    });
  }

  var existingConsent = getConsent();
  if (existingConsent === "accepted") {
    closeBanner();
    loadAnalytics();
  } else if (existingConsent === "rejected") {
    closeBanner();
    disableAnalytics();
  } else {
    openBanner("banner");
  }
})();