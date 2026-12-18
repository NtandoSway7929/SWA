(function (root, factory) {
    "use strict";

    var api = factory();

    if (typeof module === "object" && module && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.SwayphicsAdminSessionStartup = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    function projectCurrentUser(session) {
        if (
            !session ||
            session.ok !== true ||
            !session.user ||
            typeof session.user.id !== "string" ||
            !session.user.id
        ) {
            throw new Error("The administrator session did not provide a verified user identity.");
        }

        var user = { id: session.user.id };
        if (session.user.email !== undefined) {
            if (
                typeof session.user.email !== "string" ||
                session.user.email.length < 1 ||
                session.user.email.length > 254 ||
                /[\u0000-\u001f\u007f]/.test(session.user.email)
            ) {
                throw new Error("The administrator session returned an invalid email address.");
            }
            user.email = session.user.email;
        }

        return Object.freeze(user);
    }

    function createAdminSessionStartupAdapter(sessionClient) {
        if (
            !sessionClient ||
            typeof sessionClient.bootstrap !== "function" ||
            typeof sessionClient.login !== "function" ||
            typeof sessionClient.logout !== "function"
        ) {
            throw new Error("A valid Swayphics Admin Session client is required.");
        }

        return Object.freeze({
            bootstrapCurrentUser: async function () {
                // Do not catch and fall back to browser-held Supabase credentials.
                return projectCurrentUser(await sessionClient.bootstrap());
            },

            loginCurrentUser: async function (credentials) {
                // BFF errors must reach the caller; legacy login is not a fallback.
                return projectCurrentUser(await sessionClient.login(credentials));
            },

            logout: function () {
                return sessionClient.logout();
            },

            onSessionEvent: function (listener) {
                if (typeof sessionClient.onSessionEvent !== "function") {
                    throw new Error("Session events are not available from this client.");
                }
                return sessionClient.onSessionEvent(listener);
            },

            close: function () {
                if (typeof sessionClient.close === "function") {
                    sessionClient.close();
                }
            }
        });
    }

    return Object.freeze({
        createAdminSessionStartupAdapter: createAdminSessionStartupAdapter
    });
});
