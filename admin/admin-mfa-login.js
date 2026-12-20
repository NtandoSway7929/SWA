(function (root, factory) {
    "use strict";

    const api = factory();

    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }

    if (root && root.document) {
        api.attach(root);
    }
})(typeof window !== "undefined" ? window : null, function () {
    "use strict";

    const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
    const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
    const ACCESS_TOKEN_KEY = "swayphics_admin_access_token";
    const REFRESH_TOKEN_KEY = "swayphics_admin_refresh_token";
    const WELCOME_PENDING_KEY = "swayphics_admin_welcome_pending";
    const WELCOME_SEEN_KEY = "swayphics_admin_welcome_seen_user";

    function decodeJwtPayload(token) {
        if (typeof token !== "string") return null;

        const parts = token.split(".");
        if (parts.length !== 3 || !parts[1]) return null;

        try {
            const base64 = parts[1]
                .replace(/-/g, "+")
                .replace(/_/g, "/");
            const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
            return JSON.parse(atob(padded));
        } catch (_) {
            return null;
        }
    }

    function getAuthenticatorAssuranceLevel(token) {
        const payload = decodeJwtPayload(token);
        return payload && payload.aal === "aal2" ? "aal2" : "aal1";
    }

    function errorMessage(payload, status) {
        if (payload && typeof payload.msg === "string" && payload.msg.trim()) {
            return payload.msg.trim();
        }
        if (payload && typeof payload.message === "string" && payload.message.trim()) {
            return payload.message.trim();
        }
        if (payload && typeof payload.error_description === "string" && payload.error_description.trim()) {
            return payload.error_description.trim();
        }
        if (payload && typeof payload.error === "string" && payload.error.trim()) {
            return payload.error.trim();
        }
        return "The authentication service returned an unexpected response (" + status + ").";
    }

    function createAuthError(payload, status) {
        const error = new Error(errorMessage(payload, status));
        error.status = status;
        error.code = payload && (payload.code || payload.error_code || payload.error) || "";
        return error;
    }

    function createAdminMfaController(browserWindow) {
        const document = browserWindow.document;
        const elements = {
            loginForm: document.getElementById("admin-login-form"),
            loginButton: document.getElementById("login-button"),
            loginStatus: document.getElementById("login-status"),
            mfaStatus: document.getElementById("mfa-status"),
            mfaPanel: document.getElementById("admin-mfa-panel"),
            mfaHeading: document.getElementById("mfa-heading"),
            mfaDescription: document.getElementById("mfa-description"),
            mfaQrWrap: document.getElementById("mfa-qr-wrap"),
            mfaQrCode: document.getElementById("mfa-qr-code"),
            mfaSecretWrap: document.getElementById("mfa-secret-wrap"),
            mfaSecret: document.getElementById("mfa-secret"),
            mfaFactorSelectWrap: document.getElementById("mfa-factor-select-wrap"),
            mfaFactorSelect: document.getElementById("mfa-factor-select"),
            mfaVerifyForm: document.getElementById("mfa-verify-form"),
            mfaCode: document.getElementById("mfa-code"),
            mfaVerifyButton: document.getElementById("mfa-verify-button"),
            mfaCancelButton: document.getElementById("mfa-cancel-button")
        };

        const requiredElements = [
            "loginForm",
            "loginButton",
            "loginStatus",
            "mfaStatus",
            "mfaPanel",
            "mfaHeading",
            "mfaDescription",
            "mfaQrWrap",
            "mfaQrCode",
            "mfaSecretWrap",
            "mfaSecret",
            "mfaFactorSelectWrap",
            "mfaFactorSelect",
            "mfaVerifyForm",
            "mfaCode",
            "mfaVerifyButton",
            "mfaCancelButton"
        ];

        for (const key of requiredElements) {
            if (!elements[key]) {
                throw new Error("Admin MFA login markup is incomplete: " + key);
            }
        }

        let pendingSession = null;
        let pendingUserId = "";
        let factorId = "";
        let challengeId = "";
        let enrollmentMode = false;
        let qrObjectUrl = "";

        function setStatus(message, type) {
            const target = elements.mfaPanel.hidden
                ? elements.loginStatus
                : elements.mfaStatus;
            target.textContent = message || "";
            target.className = "status" + (type ? " " + type : "");
            target.hidden = !message;
        }

        function clearWelcomeMarkers() {
            try {
                browserWindow.sessionStorage.removeItem(WELCOME_PENDING_KEY);
                browserWindow.sessionStorage.removeItem(WELCOME_SEEN_KEY);
            } catch (_) {
                // Authentication must not depend on optional UI markers.
            }
        }

        function clearStoredAdminTokens() {
            try {
                browserWindow.localStorage.removeItem(ACCESS_TOKEN_KEY);
                browserWindow.localStorage.removeItem(REFRESH_TOKEN_KEY);
            } catch (_) {
                // The flow will fail closed if the final session cannot be stored.
            }
        }

        async function authRequest(path, options) {
            const settings = options || {};
            const headers = {
                apikey: SUPABASE_PUBLISHABLE_KEY,
                "Content-Type": "application/json"
            };

            if (settings.accessToken) {
                headers.Authorization = "Bearer " + settings.accessToken;
            }

            const response = await browserWindow.fetch(SUPABASE_URL + path, {
                method: settings.method || "GET",
                headers,
                body: settings.body ? JSON.stringify(settings.body) : undefined,
                cache: "no-store",
                credentials: "omit"
            });

            let payload = null;
            try {
                payload = await response.json();
            } catch (_) {
                payload = null;
            }

            if (!response.ok) {
                throw createAuthError(payload, response.status);
            }

            return payload || {};
        }

        function clearQrPreview() {
            if (qrObjectUrl && browserWindow.URL && browserWindow.URL.revokeObjectURL) {
                browserWindow.URL.revokeObjectURL(qrObjectUrl);
            }
            qrObjectUrl = "";
            elements.mfaQrCode.removeAttribute("src");
            elements.mfaQrWrap.hidden = true;
            elements.mfaSecret.textContent = "";
            elements.mfaSecretWrap.hidden = true;
        }

        function displayEnrollmentQr(factor) {
            clearQrPreview();

            const totp = factor && factor.totp ? factor.totp : {};
            const qrCode = typeof totp.qr_code === "string" ? totp.qr_code : "";
            const secret = typeof totp.secret === "string" ? totp.secret : "";

            if (/^data:image\/svg\+xml(?:;|,)/i.test(qrCode) ||
                /^data:image\/png(?:;|,)/i.test(qrCode)) {
                elements.mfaQrCode.src = qrCode;
                elements.mfaQrWrap.hidden = false;
            } else if (/^\s*<svg[\s>]/i.test(qrCode) &&
                browserWindow.Blob && browserWindow.URL &&
                typeof browserWindow.URL.createObjectURL === "function") {
                qrObjectUrl = browserWindow.URL.createObjectURL(
                    new browserWindow.Blob([qrCode], { type: "image/svg+xml" })
                );
                elements.mfaQrCode.src = qrObjectUrl;
                elements.mfaQrWrap.hidden = false;
            }

            if (secret) {
                elements.mfaSecret.textContent = secret;
                elements.mfaSecretWrap.hidden = false;
            }
        }

        function showMfaPanel(mode) {
            enrollmentMode = mode === "enroll";
            elements.loginForm.hidden = true;
            elements.mfaPanel.hidden = false;
            elements.mfaCode.value = "";
            elements.mfaVerifyButton.disabled = false;
            elements.mfaVerifyButton.textContent = "Verify code";

            if (enrollmentMode) {
                elements.mfaHeading.textContent = "Set up your authenticator";
                elements.mfaDescription.textContent =
                    "Scan the QR code with an authenticator app, or enter the setup key manually. Then enter the six-digit code generated by the app.";
            } else {
                elements.mfaHeading.textContent = "Verify your sign-in";
                elements.mfaDescription.textContent =
                    "Enter the six-digit code from your registered authenticator app to complete administrator sign-in.";
                clearQrPreview();
            }

            setStatus("", "");
        }

        function showLoginForm() {
            elements.mfaPanel.hidden = true;
            elements.loginForm.hidden = false;
            clearQrPreview();
            elements.mfaCode.value = "";
            elements.mfaFactorSelect.replaceChildren();
            elements.mfaFactorSelectWrap.hidden = true;
            pendingSession = null;
            pendingUserId = "";
            factorId = "";
            challengeId = "";
            enrollmentMode = false;
            setStatus("", "");
        }

        async function startFactorChallenge() {
            if (!pendingSession || !factorId) {
                throw new Error("The MFA sign-in attempt has expired. Sign in again.");
            }

            const challenge = await authRequest(
                "/auth/v1/factors/" + encodeURIComponent(factorId) + "/challenge",
                {
                    method: "POST",
                    accessToken: pendingSession.access_token
                }
            );

            if (!challenge || typeof challenge.id !== "string" || !challenge.id) {
                throw new Error("Supabase did not return an MFA challenge. Sign in again.");
            }

            challengeId = challenge.id;
        }

        function addFactorOptions(factors) {
            elements.mfaFactorSelect.replaceChildren();

            for (const factor of factors) {
                const option = document.createElement("option");
                option.value = factor.id;
                option.textContent = factor.friendly_name || "Authenticator";
                elements.mfaFactorSelect.appendChild(option);
            }

            elements.mfaFactorSelectWrap.hidden = factors.length < 2;
        }

        async function prepareMfa(session) {
            if (!session || typeof session.access_token !== "string" ||
                typeof session.refresh_token !== "string" ||
                !session.user || typeof session.user.id !== "string") {
                throw new Error("Supabase returned an incomplete sign-in session.");
            }

            pendingSession = session;
            pendingUserId = session.user.id;

            // The initial password session remains in memory only. It is never
            // written to localStorage or sessionStorage before AAL2 succeeds.
            const userData = await authRequest("/auth/v1/user", {
                accessToken: session.access_token
            });

            if (!userData || userData.id !== pendingUserId) {
                throw new Error("The signed-in identity could not be confirmed before MFA setup.");
            }

            // Supabase documents the authenticated factor inventory at
            // /rest/v1/auth/factors. Never infer enrolled factors from /user.
            const factors = await authRequest(
                "/rest/v1/auth/factors?select=id,factor_type,status,friendly_name",
                { accessToken: session.access_token }
            );

            if (!Array.isArray(factors)) {
                throw new Error("The authenticator inventory could not be verified.");
            }

            const verifiedFactors = factors.filter(function (factor) {
                return factor &&
                    (factor.factor_type === "totp" || factor.type === "totp") &&
                    factor.status === "verified" &&
                    typeof factor.id === "string";
            });

            if (verifiedFactors.length > 0) {
                addFactorOptions(verifiedFactors);
                factorId = verifiedFactors[0].id;
                showMfaPanel("verify");
                await startFactorChallenge();
                return;
            }

            const newFactor = await authRequest("/auth/v1/factors", {
                method: "POST",
                accessToken: session.access_token,
                body: {
                    factor_type: "totp",
                    friendly_name: "Swayphics Admin Authenticator"
                }
            });

            if (!newFactor || typeof newFactor.id !== "string" || !newFactor.id) {
                throw new Error("Supabase did not return an authenticator enrollment.");
            }

            factorId = newFactor.id;
            showMfaPanel("enroll");
            displayEnrollmentQr(newFactor);
            await startFactorChallenge();
        }

        function normalizeVerifiedSession(payload) {
            if (payload && payload.session && payload.session.access_token) {
                return payload.session;
            }
            return payload;
        }

        async function persistVerifiedSession(session) {
            if (!session || typeof session.access_token !== "string" ||
                typeof session.refresh_token !== "string") {
                throw new Error("MFA verification did not return a complete session.");
            }

            if (getAuthenticatorAssuranceLevel(session.access_token) !== "aal2") {
                throw new Error("Supabase did not confirm a second-factor session. Access was not granted.");
            }

            const verifiedUser = await authRequest("/auth/v1/user", {
                accessToken: session.access_token
            });

            if (!verifiedUser || typeof verifiedUser.id !== "string" ||
                verifiedUser.id !== pendingUserId) {
                throw new Error("The verified administrator identity did not match the sign-in attempt.");
            }

            try {
                browserWindow.localStorage.setItem(ACCESS_TOKEN_KEY, session.access_token);
                browserWindow.localStorage.setItem(REFRESH_TOKEN_KEY, session.refresh_token);
            } catch (_) {
                clearStoredAdminTokens();
                throw new Error("This browser cannot securely complete administrator sign-in. Enable site storage and try again.");
            }

            try {
                browserWindow.sessionStorage.setItem(
                    WELCOME_PENDING_KEY,
                    JSON.stringify({
                        version: 1,
                        userId: pendingUserId,
                        issuedAt: Date.now()
                    })
                );
            } catch (_) {
                // The greeting is optional; the verified session is not.
            }

            pendingSession = null;
            pendingUserId = "";
            factorId = "";
            challengeId = "";
            clearQrPreview();

            setStatus("MFA verified. Opening the admin dashboard...", "success");

            browserWindow.setTimeout(function () {
                browserWindow.location.href = "/admin-dashboard/";
            }, 500);
        }

        async function handleLogin(event) {
            event.preventDefault();

            const email = document.getElementById("admin-email").value.trim();
            const password = document.getElementById("admin-password").value;

            if (!email || !password) {
                setStatus("Enter your email address and password.", "error");
                return;
            }

            elements.loginButton.disabled = true;
            elements.loginButton.textContent = "Signing in...";
            setStatus("", "");
            clearWelcomeMarkers();
            // Preserve any already-authenticated tab until a replacement AAL2
            // session has been verified. A failed new login must not sign out
            // an existing administrator session in another tab.

            try {
                const session = await authRequest("/auth/v1/token?grant_type=password", {
                    method: "POST",
                    body: { email, password }
                });

                await prepareMfa(session);
            } catch (error) {
                pendingSession = null;
                pendingUserId = "";
                factorId = "";
                challengeId = "";
                clearQrPreview();

                const code = String(error && error.code || "").toLowerCase();
                const message = String(error && error.message || "");
                const mfaUnavailable =
                    code === "mfa_disabled" ||
                    code === "mfa_verification_disabled" ||
                    /mfa.*(disabled|not enabled)|factor.*not enabled/i.test(message);

                setStatus(
                    mfaUnavailable
                        ? "Administrator MFA is not enabled in the Supabase project yet. Sign-in is blocked until TOTP enrollment and challenge verification are enabled."
                        : (message || "Unable to sign in. Check your details and try again."),
                    "error"
                );
            } finally {
                elements.loginButton.disabled = false;
                elements.loginButton.textContent = "Sign in";
            }
        }

        async function handleMfaVerify(event) {
            event.preventDefault();

            const code = String(elements.mfaCode.value || "").trim();
            if (!/^\d{6,8}$/.test(code)) {
                setStatus("Enter the current six- to eight-digit authenticator code.", "error");
                return;
            }

            if (!pendingSession || !factorId || !challengeId) {
                setStatus("Your MFA sign-in attempt has expired. Sign in again.", "error");
                return;
            }

            elements.mfaVerifyButton.disabled = true;
            elements.mfaVerifyButton.textContent = "Verifying...";
            setStatus("", "");

            try {
                const result = await authRequest(
                    "/auth/v1/factors/" + encodeURIComponent(factorId) + "/verify",
                    {
                        method: "POST",
                        accessToken: pendingSession.access_token,
                        body: {
                            challenge_id: challengeId,
                            code: code
                        }
                    }
                );

                const verifiedSession = normalizeVerifiedSession(result);
                await persistVerifiedSession(verifiedSession);
            } catch (error) {
                const message = String(error && error.message || "");
                setStatus(
                    /invalid|expired|challenge|code/i.test(message)
                        ? "That authenticator code could not be verified. Check the code and try again."
                        : (message || "MFA verification failed. Try again."),
                    "error"
                );

                // A challenge can expire while the page is open. Prepare a fresh
                // challenge after failed verification; the current factor remains.
                try {
                    await startFactorChallenge();
                } catch (_) {
                    setStatus("Your MFA challenge expired. Sign in again to restart.", "error");
                }
            } finally {
                elements.mfaVerifyButton.disabled = false;
                elements.mfaVerifyButton.textContent = "Verify code";
            }
        }

        async function handleFactorChange() {
            const selectedFactorId = elements.mfaFactorSelect.value;
            if (!selectedFactorId || !pendingSession) return;

            factorId = selectedFactorId;
            challengeId = "";

            try {
                await startFactorChallenge();
                setStatus("", "");
            } catch (error) {
                setStatus(error.message || "Unable to start the authenticator challenge.", "error");
            }
        }

        async function handleCancel() {
            const session = pendingSession;
            showLoginForm();

            // Revoke the temporary AAL1 session on a best-effort basis. It is
            // never persisted in browser storage.
            if (session && session.access_token) {
                try {
                    await authRequest("/auth/v1/logout?scope=local", {
                        method: "POST",
                        accessToken: session.access_token
                    });
                } catch (_) {
                    // The session remains short-lived; no dashboard access was granted.
                }
            }
        }

        function attach() {
            elements.loginForm.addEventListener("submit", handleLogin);
            elements.mfaVerifyForm.addEventListener("submit", handleMfaVerify);
            elements.mfaFactorSelect.addEventListener("change", handleFactorChange);
            elements.mfaCancelButton.addEventListener("click", handleCancel);
            elements.mfaPanel.hidden = true;
        }

        return { attach };
    }

    function attach(browserWindow) {
        const controller = createAdminMfaController(browserWindow);
        controller.attach();
        return controller;
    }

    return {
        attach,
        createAdminMfaController,
        decodeJwtPayload,
        getAuthenticatorAssuranceLevel
    };
});
