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

    // Storage events run in other same-origin tabs, not in the tab that wrote.
    // Track the pair used when this tab loaded so rotations and revocations
    // cause the current page to re-verify rather than keep stale state.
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
            // If storage access is blocked, do not infer a session change.
            return;
        }

        const currentAccessToken = readStoredToken(ACCESS_TOKEN_KEY);
        const currentRefreshToken = readStoredToken(REFRESH_TOKEN_KEY);

        // A token refresh writes both keys. The first event sees the final pair;
        // the second event is ignored because the page is already reloading.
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
            // Session-marker cleanup must not block session invalidation.
        }

        if (!currentAccessToken || !currentRefreshToken) {
            window.location.replace("../admin/");
            return;
        }

        // Another tab logged in or rotated the session. Re-read and verify it.
        window.location.reload();
    });
})();
