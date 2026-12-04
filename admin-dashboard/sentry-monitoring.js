/* Swayphics admin dashboard observability.
 * Sentry DSN is a public browser key. Never put an auth token in this file.
 * Session Replay is intentionally not enabled because this dashboard handles
 * lead, customer, communications and financial information.
 */
(function (window) {
    "use strict";

    var SENTRY_DSN = "https://053e32b61ce722dd31d64ec27cbd613a@o4512540092923904.ingest.us.sentry.io/4512540160425984";
    var RELEASE = "swayphics-admin-dashboard@2026.12.04";
    var hostname = String(window.location && window.location.hostname || "").toLowerCase();
    var isLocal =
        window.location.protocol === "file:" ||
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname === "::1";

    var environment = isLocal ? "development" : "production";
    var emailPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
    var bearerPattern = /\bBearer\s+[A-Z0-9._~+\/-]+=*/gi;
    var jwtPattern = /\beyJ[A-Z0-9_-]{8,}\.[A-Z0-9_-]{8,}\.[A-Z0-9_-]{8,}\b/gi;
    var tokenParameterPattern = /\b(access_token|refresh_token|authorization|apikey|api_key|token)=([^&\s]+)/gi;
    var phonePattern = /(?<![A-Z0-9])(?:\+?27|0)[\s().-]*\d[\d\s().-]{6,}\d(?![A-Z0-9])/gi;
    var uuidPattern = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
    var allowedLogAttributes = {
        surface: true,
        feature: true,
        operation: true,
        status: true,
        duration_ms: true,
        count: true,
        reason_code: true,
        environment: true
    };
    var allowedLogLevels = {
        trace: true,
        debug: true,
        info: true,
        warn: true,
        error: true,
        fatal: true
    };

    function redactText(value) {
        if (typeof value !== "string") {
            return value;
        }

        return value
            .replace(emailPattern, "[redacted-email]")
            .replace(bearerPattern, "Bearer [redacted]")
            .replace(jwtPattern, "[redacted-token]")
            .replace(tokenParameterPattern, "$1=[redacted]")
            .replace(phonePattern, "[redacted-phone]")
            .replace(uuidPattern, "[redacted-id]");
    }

    function sanitizeUrl(value) {
        if (typeof value !== "string" || !value) {
            return value;
        }

        try {
            var parsed = new URL(value, window.location && window.location.href);
            parsed.username = "";
            parsed.password = "";
            parsed.search = "";
            parsed.hash = "";
            parsed.pathname = parsed.pathname.replace(uuidPattern, "[id]");
            return parsed.origin === "null"
                ? parsed.pathname
                : parsed.origin + parsed.pathname;
        } catch (error) {
            return redactText(value.split(/[?#]/)[0]);
        }
    }

    function safeAttributes(attributes) {
        var safe = {};

        if (!attributes || typeof attributes !== "object") {
            return safe;
        }

        Object.keys(attributes).forEach(function (key) {
            if (!allowedLogAttributes[key]) {
                return;
            }

            var value = attributes[key];

            if (typeof value === "string") {
                safe[key] = redactText(value).slice(0, 120);
            } else if (
                typeof value === "number" &&
                Number.isFinite(value)
            ) {
                safe[key] = value;
            } else if (typeof value === "boolean") {
                safe[key] = value;
            }
        });

        return safe;
    }

    function sanitizeBreadcrumb(breadcrumb) {
        if (!breadcrumb || typeof breadcrumb !== "object") {
            return null;
        }

        var category = String(breadcrumb.category || "").toLowerCase();

        // Do not collect console output, clicks, form input or typed content.
        if (
            category !== "fetch" &&
            category !== "xhr" &&
            category !== "navigation"
        ) {
            return null;
        }

        if (breadcrumb.message) {
            breadcrumb.message = redactText(breadcrumb.message);
        }

        if (breadcrumb.data && typeof breadcrumb.data === "object") {
            var data = {};
            if (breadcrumb.data.url) {
                data.url = sanitizeUrl(breadcrumb.data.url);
            }
            if (breadcrumb.data.method) {
                data.method = String(breadcrumb.data.method).slice(0, 12);
            }
            if (breadcrumb.data.status_code !== undefined) {
                data.status_code = Number(breadcrumb.data.status_code) || 0;
            }
            breadcrumb.data = data;
        }

        return breadcrumb;
    }

    function sanitizeEvent(event) {
        if (!event || typeof event !== "object") {
            return event;
        }

        // Never send account identity or arbitrary application state.
        delete event.user;
        delete event.extra;

        if (event.message) {
            event.message = redactText(event.message);
        }

        if (event.logentry) {
            if (event.logentry.message) {
                event.logentry.message = redactText(event.logentry.message);
            }
            if (event.logentry.formatted) {
                event.logentry.formatted = redactText(event.logentry.formatted);
            }
        }

        if (event.exception && Array.isArray(event.exception.values)) {
            event.exception.values.forEach(function (exception) {
                if (exception && exception.value) {
                    exception.value = redactText(exception.value);
                }
            });
        }

        if (event.request && typeof event.request === "object") {
            if (event.request.url) {
                event.request.url = sanitizeUrl(event.request.url);
            }
            delete event.request.headers;
            delete event.request.cookies;
            delete event.request.data;
            delete event.request.query_string;
        }

        if (event.breadcrumbs && Array.isArray(event.breadcrumbs.values)) {
            event.breadcrumbs.values = event.breadcrumbs.values
                .map(sanitizeBreadcrumb)
                .filter(Boolean);
        }

        if (event.transaction) {
            event.transaction = redactText(event.transaction);
        }

        return event;
    }

    function safeOperationName(name) {
        var value = String(name || "");
        if (!/^[a-z0-9._-]{1,80}$/i.test(value)) {
            return "";
        }
        return value.toLowerCase();
    }

    var diagnostics = window.SwayphicsSentryDiagnostics = {
        sdkDetected: false,
        sdkInitAttempted: false,
        sdkInitialised: false,
        helperReady: false,
        performanceTracing: false,
        status: "waiting_for_sdk",
        reason: ""
    };

    function initialiseSentry() {
        var Sentry = window.Sentry;
        diagnostics.sdkDetected = Boolean(Sentry);

        if (!Sentry || typeof Sentry.init !== "function") {
            diagnostics.status = "sdk_missing";
            diagnostics.reason = "The Sentry loader completed without exposing the browser SDK.";
            return;
        }

        try {
            diagnostics.sdkInitAttempted = true;
            window.SENTRY_RELEASE = { id: RELEASE };

            var integrations = [];
            if (typeof Sentry.browserTracingIntegration === "function") {
                integrations.push(
                    Sentry.browserTracingIntegration({
                        enableLongTask: true,
                        enableLongAnimationFrame: true
                    })
                );
                diagnostics.performanceTracing = true;
            }

            Sentry.init({
                dsn: SENTRY_DSN,
                // This manually served path is the current DSN's stable hash.
                // Local verification uses the production Worker URL with explicit CORS.
                tunnel: isLocal ? "https://swayphics.co.za/18gn2xp" : "/18gn2xp",
                transportOptions: {
                    fetchOptions: {
                        credentials: "omit"
                    }
                },
                release: RELEASE,
                environment: environment,
                sendDefaultPii: false,
                sampleRate: 1.0,
                tracesSampleRate: isLocal ? 1.0 : 0.1,
                replaysSessionSampleRate: 0,
                replaysOnErrorSampleRate: 0,
                enableLogs: true,
                maxBreadcrumbs: 30,
                tracePropagationTargets: [
                    /^https:\/\/swayphics\.co\.za\//,
                    /^https?:\/\/localhost(?::\d+)?\//,
                    /^https?:\/\/127\.0\.0\.1(?::\d+)?\//
                ],
                integrations: integrations,
                beforeSend: sanitizeEvent,
                beforeBreadcrumb: sanitizeBreadcrumb,
                beforeSendLog: function (log) {
                    if (!log || typeof log !== "object") {
                        return null;
                    }

                    var message = String(log.message || "");
                    if (!/^swa\.admin\.[a-z0-9._-]{1,100}$/i.test(message)) {
                        return null;
                    }

                    log.message = message.toLowerCase();
                    log.attributes = safeAttributes(log.attributes);
                    return log;
                }
            });

            diagnostics.sdkInitialised = typeof Sentry.isInitialized === "function"
                ? Sentry.isInitialized()
                : true;

            if (!diagnostics.sdkInitialised) {
                throw new Error("Sentry did not initialise. Check the project DSN and SDK configuration.");
            }

            diagnostics.status = "initialised";

            if (typeof Sentry.setTag === "function") {
                Sentry.setTag("app", "swayphics-admin-dashboard");
                Sentry.setTag("surface", "private-admin");
                Sentry.setTag("hosting", "github-pages");
            }

            if (Sentry.logger && typeof Sentry.logger.info === "function") {
                Sentry.logger.info("swa.admin.monitoring.ready", {
                    surface: "admin-dashboard",
                    feature: "observability",
                    environment: environment
                });
            }

            window.SwayphicsObservability = Object.freeze({
                log: function (level, name, attributes) {
                    var operation = safeOperationName(name);
                    if (
                        !operation ||
                        !allowedLogLevels[level] ||
                        !Sentry.logger ||
                        typeof Sentry.logger[level] !== "function"
                    ) {
                        return;
                    }

                    Sentry.logger[level](
                        "swa.admin." + operation,
                        safeAttributes(attributes)
                    );
                },

                measure: function (name, callback) {
                    var operation = safeOperationName(name);
                    if (!operation || typeof callback !== "function") {
                        return typeof callback === "function" ? callback() : undefined;
                    }

                    if (typeof Sentry.startSpan !== "function") {
                        return callback();
                    }

                    return Sentry.startSpan(
                        {
                            name: "swa.admin." + operation,
                            op: "ui.action"
                        },
                        callback
                    );
                }
            });

            diagnostics.helperReady = true;

        } catch (error) {
            diagnostics.status = "init_failed";
            diagnostics.reason = redactText(
                String(error && (error.message || error.name) || "Unknown SDK initialisation error")
            ).slice(0, 180);
        }
    }

    // Sentry's official project Loader Script calls this after the SDK loads.
    // Defining it before the loader script also lets the SDK buffer early errors.
    window.sentryOnLoad = initialiseSentry;
})(window);
