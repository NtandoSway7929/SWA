/* =========================================================
   SWAYPHICS - SERVICE PAGE SHARED SCRIPTS
   Cookie consent, analytics and simple page interactions
   ========================================================= */

(function () {
    "use strict";

    const CONSENT_KEY = "swayphics_cookie_consent";
    const SESSION_KEY = "swayphics_cookie_analytics_session";
    const POLICY_VERSION = "2026-12-18";
    const GA_MEASUREMENT_ID = "G-YNVEVHGFTZ";
    const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
    const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";

    const banner = document.getElementById("sway-cookie-banner");
    const acceptButton = document.getElementById("sway-cookie-accept");
    const rejectButton = document.getElementById("sway-cookie-reject");

    if (!banner || !acceptButton || !rejectButton) return;

    let selectionSource = "banner";

        function getConsentFromCookie() {
        const prefix = CONSENT_KEY + "=";
        const cookies = String(document.cookie || "").split(";");

        for (let index = 0; index < cookies.length; index += 1) {
            const cookie = cookies[index].trim();
            if (cookie.indexOf(prefix) !== 0) continue;

            try {
                const value = decodeURIComponent(cookie.slice(prefix.length));
                return value === "accepted" || value === "rejected" ? value : null;
            } catch (error) {
                return null;
            }
        }

        return null;
    }

    function writeConsentCookie(value) {
        const host = String(window.location && window.location.hostname || "").toLowerCase();
        const isSwayphicsDomain =
            host === "swayphics.co.za" || host.endsWith(".swayphics.co.za");
        const domainAttribute = isSwayphicsDomain ? "; Domain=swayphics.co.za" : "";
        const secureAttribute =
            window.location && window.location.protocol === "https:" ? "; Secure" : "";

        document.cookie =
            CONSENT_KEY + "=" + encodeURIComponent(value) +
            "; Max-Age=31536000; Path=/; SameSite=Lax" +
            domainAttribute + secureAttribute;

        return getConsentFromCookie() === value;
    }

    function getConsent() {
        const sharedConsent = getConsentFromCookie();
        if (sharedConsent) return sharedConsent;

        try {
            const legacyConsent = localStorage.getItem(CONSENT_KEY);
            if (legacyConsent !== "accepted" && legacyConsent !== "rejected") return null;

            if (writeConsentCookie(legacyConsent)) {
                localStorage.removeItem(CONSENT_KEY);
            }

            return legacyConsent;
        } catch (error) {
            return null;
        }
    }

    function storeConsent(value) {
        if (writeConsentCookie(value)) {
            try {
                localStorage.removeItem(CONSENT_KEY);
            } catch (error) {
                console.warn("The legacy cookie preference could not be cleared.", error);
            }
            return;
        }

        try {
            localStorage.setItem(CONSENT_KEY, value);
        } catch (error) {
            console.warn("Cookie consent could not be stored.", error);
        }
    }

    function getConsentSessionId() {
        try {
            let sessionId = sessionStorage.getItem(SESSION_KEY);
            if (!sessionId && window.crypto && typeof window.crypto.randomUUID === "function") {
                sessionId = window.crypto.randomUUID();
                sessionStorage.setItem(SESSION_KEY, sessionId);
            }
            return sessionId || "";
        } catch (error) {
            return "";
        }
    }

    function recordConsentEvent(value, previousValue, source) {
        const sessionId = getConsentSessionId();
        if (!sessionId || previousValue === value) return;

        let eventType = value;
        if (previousValue) {
            eventType =
                previousValue === "accepted" && value === "rejected"
                    ? "withdrawn"
                    : "changed";
        }

        const payload = {
            session_id: sessionId,
            event_type: eventType,
            analytics_consent: value === "accepted",
            source: source === "preferences" ? "preferences" : "banner",
            policy_version: POLICY_VERSION,
            page_path: String(window.location.pathname || "/").slice(0, 240)
        };

        fetch(SUPABASE_URL + "/rest/v1/swayphics_cookie_consent_events", {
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
            console.warn("Cookie consent analytics could not be recorded.", error);
        });
    }

    function clearGoogleAnalyticsCookies() {
        const names = document.cookie
            .split(";")
            .map(function (item) { return item.trim().split("=")[0]; })
            .filter(function (name) { return /^_ga(?:_|$)|^_gid$|^_gat(?:_|$)/i.test(name); });

        const host = String(window.location.hostname || "").toLowerCase();
        const domains = [""];
        if (host) domains.push(host);
        if (host === "swayphics.co.za" || host.endsWith(".swayphics.co.za")) {
            domains.push("swayphics.co.za", ".swayphics.co.za");
        }

        names.forEach(function (name) {
            domains.forEach(function (domain) {
                document.cookie =
                    name + "=; Max-Age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" +
                    (domain ? "; domain=" + domain : "") +
                    "; SameSite=Lax";
            });
        });
    }

    function disableAnalytics() {
        window["ga-disable-" + GA_MEASUREMENT_ID] = true;
        if (typeof window.gtag === "function") {
            window.gtag("consent", "update", { analytics_storage: "denied" });
        }
        clearGoogleAnalyticsCookies();
    }

    function loadAnalytics() {
        const disableKey = "ga-disable-" + GA_MEASUREMENT_ID;

        if (window.swayphicsAnalyticsLoaded) {
            window[disableKey] = false;
            if (typeof window.gtag === "function") {
                window.gtag("consent", "update", { analytics_storage: "granted" });
            }
            return;
        }

        window[disableKey] = false;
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

        const script = document.createElement("script");
        script.async = true;
        script.src =
            "https://www.googletagmanager.com/gtag/js?id=" +
            encodeURIComponent(GA_MEASUREMENT_ID);
        document.head.appendChild(script);
    }

    function openBanner(source) {
        selectionSource = source === "preferences" ? "preferences" : "banner";
        banner.hidden = false;
        requestAnimationFrame(function () {
            banner.classList.add("is-visible");
        });
    }

    function closeBanner() {
        banner.classList.remove("is-visible");
        window.setTimeout(function () {
            banner.hidden = true;
        }, 350);
    }

    function setConsent(value, source) {
        const previousValue = getConsent();

        storeConsent(value);

        recordConsentEvent(value, previousValue, source || selectionSource);

        if (value === "accepted") {
            loadAnalytics();
        } else {
            disableAnalytics();
        }
    }

    acceptButton.addEventListener("click", function () {
        setConsent("accepted", selectionSource);
        closeBanner();
    });

    rejectButton.addEventListener("click", function () {
        setConsent("rejected", selectionSource);
        closeBanner();
    });

    document.addEventListener("click", function (event) {
        const trigger = event.target && typeof event.target.closest === "function"
            ? event.target.closest("#sway-cookie-preferences")
            : null;
        if (!trigger) return;
        event.preventDefault();
        openBanner("preferences");
    });

    window.swayphicsOpenCookiePreferences = function () {
        openBanner("preferences");
    };

    const existingConsent = getConsent();
    if (existingConsent === "accepted") {
        loadAnalytics();
    } else if (existingConsent === "rejected") {
        disableAnalytics();
        banner.hidden = true;
    } else {
        openBanner("banner");
    }
})();

document.addEventListener("DOMContentLoaded", function () {
    const nav = document.querySelector(".sp-header");
    const menu = document.getElementById("sp-mobile-navigation");
    const toggle = document.querySelector(".sp-mobile-toggle");

    function updateNavigation() {
        if (!nav) return;
        nav.classList.toggle("is-scrolled", window.scrollY > 40);
    }

    function closeMobileMenu() {
        if (!menu || !toggle) return;
        menu.classList.remove("is-open");
        toggle.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Open navigation");
    }

    const deferredBackgrounds = Array.from(
        document.querySelectorAll("[data-sp-next-image]")
    );

    function loadDeferredBackground(section) {
        const source = section.getAttribute("data-sp-next-image");
        if (!source) return;

        let imageUrl;
        try {
            const parsed = new URL(source, window.location.href);
            if (parsed.protocol !== "https:" || parsed.hostname !== "images.unsplash.com") {
                return;
            }
            imageUrl = parsed.href;
        } catch (error) {
            return;
        }

        section.style.setProperty("--sp-next-image", 'url("' + imageUrl + '")');
        section.removeAttribute("data-sp-next-image");
    }

    if (deferredBackgrounds.length) {
        if ("IntersectionObserver" in window) {
            const backgroundObserver = new IntersectionObserver(function (entries, observer) {
                entries.forEach(function (entry) {
                    if (!entry.isIntersecting) return;
                    loadDeferredBackground(entry.target);
                    observer.unobserve(entry.target);
                });
            }, { rootMargin: "600px 0px" });

            deferredBackgrounds.forEach(function (section) {
                backgroundObserver.observe(section);
            });
        } else {
            deferredBackgrounds.forEach(loadDeferredBackground);
        }
    }

    if (nav) {
        window.addEventListener("scroll", updateNavigation, { passive: true });
        updateNavigation();
    }

    if (menu && toggle) {
        toggle.addEventListener("click", function () {
            const isOpen = menu.classList.toggle("is-open");
            toggle.classList.toggle("is-open", isOpen);
            toggle.setAttribute("aria-expanded", String(isOpen));
            toggle.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
        });

        menu.addEventListener("click", function (event) {
            if (event.target.closest("a")) closeMobileMenu();
        });

        document.addEventListener("click", function (event) {
            if (!menu.classList.contains("is-open")) return;
            if (!menu.contains(event.target) && !toggle.contains(event.target)) {
                closeMobileMenu();
            }
        });

        window.addEventListener("resize", function () {
            if (window.innerWidth > 700) closeMobileMenu();
        });
    }
});
