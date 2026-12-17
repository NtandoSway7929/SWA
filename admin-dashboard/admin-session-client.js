(function (root, factory) {
    "use strict";

    var api = factory();

    if (typeof module === "object" && module && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.SwayphicsAdminSessionClient = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    var ROUTES = Object.freeze({
        rest: "/v1/rest/v1/",
        functions: "/v1/functions/v1/",
        storage: "/v1/storage/v1/"
    });
    var SAFE_METHODS = Object.freeze(["GET", "HEAD", "OPTIONS"]);
    var ALLOWED_METHODS = Object.freeze(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
    var FORBIDDEN_HEADERS = Object.freeze([
        "authorization",
        "apikey",
        "cookie",
        "host",
        "origin",
        "x-csrf-token"
    ]);
    var SESSION_EVENT_NAME = "swayphics-admin-session";
    var CHANNEL_NAME = "swayphics-admin-session";

    function validateBaseUrl(value) {
        var parsed;
        try {
            parsed = new URL(String(value || ""));
        } catch (error) {
            throw new Error("A valid HTTPS admin BFF base URL is required.");
        }

        if (
            parsed.protocol !== "https:" ||
            parsed.username ||
            parsed.password ||
            parsed.search ||
            parsed.hash ||
            parsed.pathname !== "/"
        ) {
            throw new Error("The admin BFF base URL must be an HTTPS origin without credentials or a path.");
        }
        return parsed.origin;
    }

    function isPlainObject(value) {
        if (!value || Object.prototype.toString.call(value) !== "[object Object]") return false;
        var prototype = Object.getPrototypeOf(value);
        return prototype === null || Object.getPrototypeOf(prototype) === null;
    }

    function safeError(payload, status) {
        var code = payload && typeof payload.error === "string" ? payload.error : "";
        var messages = {
            invalid_credentials: "The email address or password is incorrect.",
            authentication_temporarily_limited: "Sign-in is temporarily limited. Try again later.",
            active_swayphics_admin_required: "This account does not have active Swayphics administrator access.",
            session_expired: "Your administrator session has expired. Sign in again.",
            csrf_validation_failed: "The security check failed. Reload the dashboard and try again.",
            origin_not_allowed: "This administrator origin is not approved.",
            session_unavailable: "The administrator session service is temporarily unavailable."
        };
        var error = new Error(messages[code] || ("Admin request failed (" + status + ")."));
        error.status = status;
        error.code = code || "ADMIN_BFF_REQUEST_FAILED";
        return error;
    }

    function createAdminSessionClient(options) {
        options = options || {};
        var baseOrigin = validateBaseUrl(options.baseUrl);
        var fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
        if (typeof fetchImpl !== "function") throw new Error("Fetch is not available for the admin BFF client.");

        var csrfToken = null;
        var closed = false;
        var listeners = new Set();
        var channel = null;

        function emit(type, remote) {
            var event = Object.freeze({ type: type, remote: remote === true });
            listeners.forEach(function (listener) {
                try { listener(event); } catch (error) {
                    // One module must not prevent other modules from receiving a session event.
                }
            });
        }

        function broadcast(type) {
            if (!channel || typeof channel.postMessage !== "function") return;
            try {
                // Cross-tab messages contain only an event name, never credentials or identifiers.
                channel.postMessage({ type: type });
            } catch (error) {
                // BroadcastChannel is a best-effort UI synchronisation mechanism.
            }
        }

        if (typeof options.broadcastChannelFactory === "function") {
            channel = options.broadcastChannelFactory(CHANNEL_NAME);
        } else if (typeof BroadcastChannel === "function") {
            try { channel = new BroadcastChannel(CHANNEL_NAME); } catch (error) { channel = null; }
        }

        if (channel) {
            channel.onmessage = function (messageEvent) {
                var type = messageEvent && messageEvent.data && messageEvent.data.type;
                if (type !== "logout" && type !== "session-invalid") return;
                csrfToken = null;
                emit(type, true);
            };
        }

        function routeUrl(kind, path) {
            var prefix = ROUTES[kind];
            if (!prefix) throw new Error("Unsupported admin BFF route family.");
            if (typeof path !== "string" || !path.startsWith("/")) {
                throw new Error("Admin BFF paths must be absolute-path references.");
            }
            // Validate the original upstream family and the resolved same-origin URL.
            var expectedInputPrefix = kind === "rest"
                ? "/rest/v1/"
                : kind === "functions"
                    ? "/functions/v1/"
                    : "/storage/v1/";
            if (!path.startsWith(expectedInputPrefix)) {
                throw new Error("Admin BFF request path is outside the selected route family.");
            }
            var target;
            try {
                target = new URL(path, baseOrigin);
            } catch (error) {
                throw new Error("Invalid admin BFF request path.");
            }
            if (
                target.origin !== baseOrigin ||
                target.username ||
                target.password ||
                target.hash ||
                !target.pathname.startsWith(expectedInputPrefix)
            ) {
                throw new Error("Admin BFF request path is outside the selected route family.");
            }

            // Route names in the BFF are fixed; the upstream API family is preserved after the prefix.

            target.pathname = prefix.replace(/\/$/, "") + target.pathname.slice(expectedInputPrefix.length - 1);
            return target;
        }

        function requestOptions(kind, path, requestOptions, requireCsrf) {
            if (closed) throw new Error("The admin BFF client is closed.");
            requestOptions = requestOptions || {};
            var method = String(requestOptions.method || "GET").toUpperCase();
            if (ALLOWED_METHODS.indexOf(method) === -1) {
                throw new Error("Unsupported admin BFF request method.");
            }

            var headers = new Headers(requestOptions.headers || {});
            FORBIDDEN_HEADERS.forEach(function (name) {
                if (headers.has(name)) {
                    throw new Error("Authentication and origin headers are managed by the admin BFF client.");
                }
            });

            if (requireCsrf && SAFE_METHODS.indexOf(method) === -1) {
                if (typeof csrfToken !== "string" || !csrfToken) {
                    throw new Error("The administrator session must be bootstrapped before changing data.");
                }
                headers.set("x-csrf-token", csrfToken);
            }

            var body = requestOptions.body;
            if (isPlainObject(body) || Array.isArray(body)) {
                body = JSON.stringify(body);
                if (!headers.has("content-type")) headers.set("content-type", "application/json");
            }

            var target = routeUrl(kind, path);
            return {
                url: target.href,
                init: Object.assign({}, requestOptions, {
                    method: method,
                    headers: headers,
                    body: body,
                    credentials: "include",
                    mode: "cors",
                    cache: "no-store",
                    redirect: "error"
                })
            };
        }

        async function send(kind, path, init, requireCsrf) {
            var prepared = requestOptions(kind, path, init, requireCsrf);
            var response = await fetchImpl(prepared.url, prepared.init);
            if (response.status === 401) {
                csrfToken = null;
                emit("session-invalid", false);
                broadcast("session-invalid");
            }
            return response;
        }

        function sessionRequest(path, method, body, withCsrf) {
            if (closed) throw new Error("The admin BFF client is closed.");
            var headers = new Headers({ "content-type": "application/json" });
            if (withCsrf) {
                if (!csrfToken) throw new Error("The administrator session must be bootstrapped before this action.");
                headers.set("x-csrf-token", csrfToken);
            }
            return fetchImpl(baseOrigin + path, {
                method: method,
                headers: headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                credentials: "include",
                mode: "cors",
                cache: "no-store",
                redirect: "error"
            });
        }

        async function readSessionResponse(response) {
            var payload = null;
            try { payload = await response.json(); } catch (error) {}
            if (!response.ok) {
                if (response.status === 401) csrfToken = null;
                throw safeError(payload, response.status);
            }
            if (
                !payload ||
                payload.ok !== true ||
                !payload.user ||
                typeof payload.user.id !== "string" ||
                !payload.user.id
            ) {
                throw new Error("The admin BFF returned an invalid session response.");
            }
            if (
                typeof payload.csrf_token !== "string" ||
                !/^[A-Za-z0-9_-]{40,60}$/.test(payload.csrf_token)
            ) {
                throw new Error("The admin BFF did not issue a valid CSRF token.");
            }
            var user = { id: payload.user.id };
            if (payload.user.email !== undefined) {
                if (
                    typeof payload.user.email !== "string" ||
                    payload.user.email.length < 1 ||
                    payload.user.email.length > 254 ||
                    /[\u0000-\u001f\u007f]/.test(payload.user.email)
                ) {
                    throw new Error("The admin BFF returned an invalid session response.");
                }
                user.email = payload.user.email;
            }
            csrfToken = payload.csrf_token;
            return Object.freeze({
                ok: true,
                user: Object.freeze(user),
                expires_at: Number.isFinite(Number(payload.expires_at)) ? Number(payload.expires_at) : null
            });
        }

        return Object.freeze({
            login: async function (credentials) {
                if (
                    !credentials ||
                    typeof credentials.email !== "string" ||
                    typeof credentials.password !== "string"
                ) {
                    throw new Error("A valid administrator email and password are required.");
                }
                csrfToken = null;
                var response = await sessionRequest("/v1/session/login", "POST", {
                    email: credentials.email,
                    password: credentials.password
                }, false);
                var session = await readSessionResponse(response);
                emit("login", false);
                broadcast("login");
                return session;
            },

            bootstrap: async function () {
                var response = await sessionRequest("/v1/session", "GET");
                try {
                    return await readSessionResponse(response);
                } catch (error) {
                    if (response.status === 401) {
                        csrfToken = null;
                        emit("session-invalid", false);
                        broadcast("session-invalid");
                    }
                    throw error;
                }
            },

            refresh: async function () {
                var response = await sessionRequest("/v1/session/refresh", "POST", {}, true);
                if (response.status === 401) {
                    csrfToken = null;
                    emit("session-invalid", false);
                    broadcast("session-invalid");
                }
                if (!response.ok) {
                    var payload = null;
                    try { payload = await response.json(); } catch (error) {}
                    throw safeError(payload, response.status);
                }
                return true;
            },

            logout: async function () {
                var response = await sessionRequest("/v1/session/logout", "POST", {}, true);
                if (!response.ok) {
                    if (response.status === 401) {
                        csrfToken = null;
                        emit("session-invalid", false);
                        broadcast("session-invalid");
                    }
                    var payload = null;
                    try { payload = await response.json(); } catch (error) {}
                    throw safeError(payload, response.status);
                }
                csrfToken = null;
                emit("logout", false);
                broadcast("logout");
                return true;
            },

            request: async function (kind, path, init) {
                return send(kind, path, init || {}, true);
            },

            onSessionEvent: function (listener) {
                if (typeof listener !== "function") throw new Error("A session event listener is required.");
                listeners.add(listener);
                return function () { listeners.delete(listener); };
            },

            close: function () {
                if (closed) return;
                closed = true;
                csrfToken = null;
                listeners.clear();
                if (channel && typeof channel.close === "function") channel.close();
                channel = null;
            }
        });
    }

    return Object.freeze({
        createAdminSessionClient: createAdminSessionClient
    });
});
