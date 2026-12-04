/* Loads the official Sentry Browser SDK from jsDelivr.
 * This is used only because the user's network cannot reach Sentry's own CDN.
 */
(function (window) {
    "use strict";

    var diagnostics = window.SwayphicsSentryDiagnostics =
        window.SwayphicsSentryDiagnostics || {};

    diagnostics.loaderStarted = true;
    diagnostics.loaderHost = "cdn.jsdelivr.net";
    diagnostics.loaderStatus = "loading";

    var pendingErrors = [];
    var MAX_PENDING_ERRORS = 10;
    var listenersAttached = false;

    function queueError(error) {
        if (pendingErrors.length >= MAX_PENDING_ERRORS) {
            pendingErrors.shift();
        }
        pendingErrors.push(error);
    }

    function onWindowError(event) {
        if (event && event.error) {
            queueError(event.error);
        } else if (event && event.message) {
            queueError(new Error(String(event.message).slice(0, 300)));
        }
    }

    function onUnhandledRejection(event) {
        var reason = event && event.reason;
        if (reason instanceof Error) {
            queueError(reason);
        } else if (reason) {
            queueError(new Error(String(reason).slice(0, 300)));
        }
    }

    try {
        window.addEventListener("error", onWindowError);
        window.addEventListener("unhandledrejection", onUnhandledRejection);
        listenersAttached = true;
    } catch (error) {
        // Error buffering is best-effort; the dashboard must keep loading.
    }

    import("https://cdn.jsdelivr.net/npm/@sentry/browser@11.23.0/+esm")
        .then(function (Sentry) {
            window.Sentry = Sentry;
            diagnostics.loaderStatus = "downloaded";
            diagnostics.sdkDetected = true;

            if (typeof window.sentryOnLoad !== "function") {
                diagnostics.status = "callback_missing";
                diagnostics.reason = "The Swayphics monitoring callback was not ready.";
                return;
            }

            window.sentryOnLoad();

            if (diagnostics.helperReady && listenersAttached) {
                window.removeEventListener("error", onWindowError);
                window.removeEventListener("unhandledrejection", onUnhandledRejection);

                pendingErrors.forEach(function (error) {
                    try {
                        Sentry.captureException(error);
                    } catch (captureError) {
                        // Keep monitoring failures isolated from the app.
                    }
                });
                pendingErrors = [];
            }
        })
        .catch(function (error) {
            diagnostics.loaderStatus = "download_failed";
            diagnostics.status = "sdk_missing";
            diagnostics.reason =
                "The alternate Sentry package host could not be reached. " +
                String(error && (error.message || error.name) || "Network error")
                    .replace(/https?:\/\/\S+/g, "[external URL]")
                    .slice(0, 140);
            pendingErrors = [];
        });
})(window);
