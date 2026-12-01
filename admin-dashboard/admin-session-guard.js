(function () {
    "use strict";

    const ACCESS_TOKEN_KEY = "swayphics_admin_access_token";
    const REFRESH_TOKEN_KEY = "swayphics_admin_refresh_token";
    let redirecting = false;

    // localStorage changes are delivered to every other same-origin tab.
    // Keep an already-open admin tab from continuing with a bearer token
    // retained in memory after another tab signs out or invalidates the session.
    window.addEventListener("storage", function (event) {
        if (!event || event.newValue !== null) return;

        const sessionStorageChanged =
            event.key === null ||
            event.key === ACCESS_TOKEN_KEY ||
            event.key === REFRESH_TOKEN_KEY;

        if (!sessionStorageChanged || redirecting) return;

        try {
            if (event.storageArea && event.storageArea !== window.localStorage) {
                return;
            }
        } catch (error) {
            // If the browser blocks storage access, do not infer a session change.
            return;
        }

        redirecting = true;

        try {
            window.sessionStorage.removeItem("swayphics_admin_welcome_pending");
            window.sessionStorage.removeItem("swayphics_admin_welcome_seen_user");
        } catch (error) {
            // Session marker cleanup must not block the sign-in redirect.
        }

        document.documentElement.setAttribute("data-admin-session-revoked", "true");
        window.location.replace("../admin/");
    });
})();
