(function () {
    "use strict";

    const ACCESS_TOKEN_KEY = "swayphics_admin_access_token";
    const REFRESH_TOKEN_KEY = "swayphics_admin_refresh_token";
    let redirecting = false;

    function readStoredToken(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (error) {
            return null;
        }
    }

    // Snapshot the pair that this tab authenticated with. Storage events are
    // delivered to other same-origin tabs, not the tab that made the change.
    let lastAccessToken = readStoredToken(ACCESS_TOKEN_KEY);
    let lastRefreshToken = readStoredToken(REFRESH_TOKEN_KEY);

    window.addEventListener("storage", function (event) {
        if (!event) return;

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

        const currentAccessToken = readStoredToken(ACCESS_TOKEN_KEY);
        const currentRefreshToken = readStoredToken(REFRESH_TOKEN_KEY);

        // Multiple token writes can produce separate events. Compare the whole
        // pair so the second event from the same rotation does not reload twice.
        if (
            currentAccessToken === lastAccessToken &&
            currentRefreshToken === lastRefreshToken
        ) {
            return;
        }

        lastAccessToken = currentAccessToken;
        lastRefreshToken = currentRefreshToken;
        redirecting = true;

        try {
            window.sessionStorage.removeItem("swayphics_admin_welcome_pending");
            window.sessionStorage.removeItem("swayphics_admin_welcome_seen_user");
        } catch (error) {
            // Session marker cleanup must not block sign-in or reload.
        }

        if (!currentAccessToken || !currentRefreshToken) {
            const isPhase4Staging = window.location.hostname === "swayphics-phase4-staging-preview-swayphics.vercel.app";
            window.location.replace(isPhase4Staging ? "phase4-staging-login.html" : "../admin/index.html");
            return;
        }

        // A refresh or new login occurred in another tab. Re-read and verify
        // the current session instead of continuing with stale in-memory tokens.
        window.location.reload();
    });
})();
