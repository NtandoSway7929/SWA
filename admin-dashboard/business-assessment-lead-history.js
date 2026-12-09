(function () {
    "use strict";

    const PRODUCTION_CONFIG = Object.freeze({
        url: "https://sqifhribgsqfaxgtobsa.supabase.co",
        publishableKey: "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB"
    });
    const STAGING_HOSTS = new Set([
        "swayphics-phase4-staging-preview-swayphics.vercel.app",
        "swayphics-phase4-staging-preview-git-feat-bof-708d52-swayphics.vercel.app"
    ]);
    const PRODUCTION_HOSTS = new Set(["swayphics.co.za", "www.swayphics.co.za"]);
    const ACCESS_TOKEN_KEY = "swayphics_admin_access_token";
    const REFRESH_TOKEN_KEY = "swayphics_admin_refresh_token";

    function resolveSupabaseConfig(hostname, injectedConfig) {
        const host = String(hostname || "").toLowerCase();
        if (PRODUCTION_HOSTS.has(host)) return PRODUCTION_CONFIG;
        if (!STAGING_HOSTS.has(host) || !injectedConfig || typeof injectedConfig !== "object") {
            return null;
        }

        const urlValue = typeof injectedConfig.url === "string" ? injectedConfig.url.trim() : "";
        const publishableKey = typeof injectedConfig.publishableKey === "string"
            ? injectedConfig.publishableKey.trim()
            : "";

        try {
            const url = new URL(urlValue);
            const validProjectUrl =
                url.protocol === "https:" &&
                /^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname) &&
                !url.username && !url.password && !url.port &&
                (url.pathname === "" || url.pathname === "/") &&
                !url.search && !url.hash &&
                url.origin !== PRODUCTION_CONFIG.url;
            const validPublicKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey);
            if (!validProjectUrl || !validPublicKey) return null;
            return Object.freeze({ url: url.origin, publishableKey });
        } catch (error) {
            return null;
        }
    }

    const config = resolveSupabaseConfig(
        window.location.hostname,
        window.SWAYPHICS_SUPABASE_CONFIG
    );
    if (!config) return;

    let sessionVerified = false;
    let pendingLeadId = "";
    let activeRefresh = null;

    function create(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function token() {
        try {
            return window.localStorage.getItem(ACCESS_TOKEN_KEY) || "";
        } catch (error) {
            return "";
        }
    }

    async function refreshAdminToken() {
        if (activeRefresh) return activeRefresh;
        let refreshToken = "";
        try {
            refreshToken = window.localStorage.getItem(REFRESH_TOKEN_KEY) || "";
        } catch (error) {
            return "";
        }
        if (!refreshToken) return "";

        activeRefresh = (async function () {
            try {
                const response = await fetch(
                    config.url + "/auth/v1/token?grant_type=refresh_token",
                    {
                        method: "POST",
                        headers: {
                            apikey: config.publishableKey,
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            grant_type: "refresh_token",
                            refresh_token: refreshToken
                        }),
                        cache: "no-store"
                    }
                );
                if (!response.ok) return "";
                const session = await response.json();
                if (!session || !session.access_token || !session.refresh_token) return "";
                window.localStorage.setItem(ACCESS_TOKEN_KEY, session.access_token);
                window.localStorage.setItem(REFRESH_TOKEN_KEY, session.refresh_token);
                return session.access_token;
            } catch (error) {
                return "";
            } finally {
                activeRefresh = null;
            }
        })();
        return activeRefresh;
    }

    async function request(path, options, retry401) {
        const requestOptions = Object.assign({ method: "GET" }, options || {});
        const headers = Object.assign({
            apikey: config.publishableKey,
            Authorization: "Bearer " + token(),
            "Content-Type": "application/json"
        }, requestOptions.headers || {});
        requestOptions.headers = headers;
        requestOptions.cache = "no-store";

        let response = await fetch(config.url + path, requestOptions);
        if (response.status === 401 && retry401 !== false) {
            const refreshed = await refreshAdminToken();
            if (refreshed) {
                headers.Authorization = "Bearer " + refreshed;
                response = await fetch(config.url + path, requestOptions);
            }
        }
        if (!response.ok) {
            throw new Error(
                response.status === 401 || response.status === 403
                    ? "Your administrator session could not access linked assessment history."
                    : "Linked assessment history could not be loaded."
            );
        }
        if (response.status === 204) return null;
        return response.json();
    }

    async function verifyAdminSession() {
        const currentToken = token();
        if (!currentToken) return false;

        const user = await request("/auth/v1/user", { method: "GET" });
        if (!user || typeof user.id !== "string" || !user.id) return false;

        const isAdmin = await request("/rest/v1/rpc/is_swayphics_admin", {
            method: "POST",
            body: "{}"
        });
        return isAdmin === true;
    }

    async function loadLinkedAssessments(leadId) {
        const query = new URLSearchParams({
            select: "id,assessment_version,status,business_name,report,contact_requested,submitted_at",
            lead_id: "eq." + String(leadId),
            order: "submitted_at.desc",
            limit: "20"
        });
        const rows = await request("/rest/v1/business_assessments?" + query.toString());
        return Array.isArray(rows) ? rows : [];
    }

    function dateLabel(value) {
        if (!value) return "Date not recorded";
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) return "Date not recorded";
        return new Intl.DateTimeFormat("en-ZA", {
            dateStyle: "medium",
            timeStyle: "short"
        }).format(date);
    }

    function summary(report) {
        const parts = [];
        if (report && report.industry && report.industry.label) {
            parts.push(report.industry.label);
        }
        if (report && report.website_status) {
            parts.push("Website: " + report.website_status);
        }
        if (report && report.priority && report.priority.label) {
            parts.push("Priority: " + report.priority.label);
        }
        return parts.join(" · ") || "Respondent answers saved";
    }

    function renderHistory(section, rows) {
        const content = create("div", "bfa-lead-history-content");
        if (!rows.length) {
            content.appendChild(create(
                "p",
                "bfa-lead-history-empty",
                "No Business Opportunity Finder assessments have been linked to this lead."
            ));
            section.appendChild(content);
            return;
        }

        rows.forEach(function (item) {
            const card = create("article", "bfa-lead-history-card");
            const report = item.report && typeof item.report === "object" ? item.report : {};
            const header = create("div", "bfa-lead-history-card-header");
            header.appendChild(create(
                "strong",
                "bfa-lead-history-title",
                report.title || item.business_name || "Business assessment"
            ));
            header.appendChild(create(
                "span",
                "bfa-lead-history-status",
                String(item.status || "completed").replace(/_/g, " ")
            ));
            card.appendChild(header);
            card.appendChild(create("p", "bfa-lead-history-summary", summary(report)));
            card.appendChild(create(
                "p",
                "bfa-lead-history-meta",
                dateLabel(item.submitted_at) + " · " + String(item.assessment_version || "Version not recorded")
            ));

            const findings = Array.isArray(report.findings) ? report.findings : [];
            if (findings.length) {
                const evidence = create("div", "bfa-lead-history-findings");
                evidence.appendChild(create(
                    "span",
                    "bfa-lead-history-evidence-label",
                    "ASSESSMENT FINDINGS"
                ));
                findings.slice(0, 3).forEach(function (finding) {
                    const itemRow = create("p", "bfa-lead-history-finding");
                    const classification = finding && finding.evidence_classification === "self_reported"
                        ? "SELF-REPORTED"
                        : "UNVERIFIED";
                    itemRow.appendChild(create("span", "bfa-lead-history-finding-class", classification));
                    itemRow.appendChild(create(
                        "strong",
                        "bfa-lead-history-finding-title",
                        finding && finding.title ? finding.title : "Opportunity identified"
                    ));
                    evidence.appendChild(itemRow);
                });
                card.appendChild(evidence);
            }

            const contactState = item.contact_requested === true
                ? "Respondent requested contact"
                : "Assessment only · no contact request";
            card.appendChild(create("p", "bfa-lead-history-contact-state", contactState));

            const link = create("a", "bfa-lead-history-link", "Review full assessment");
            link.href = "business-assessments.html?assessment=" + encodeURIComponent(item.id);
            card.appendChild(link);
            content.appendChild(card);
        });

        section.appendChild(content);
    }

    function mountLeadHistory(modal, leadId) {
        if (!modal || !leadId || modal.dataset.bfaLeadHistory) return;
        modal.dataset.bfaLeadHistory = "loading";

        const body = modal.querySelector(".sway-lead-profile-body");
        if (!body) {
            delete modal.dataset.bfaLeadHistory;
            return;
        }

        const section = create("section", "sway-lead-profile-section bfa-lead-history");
        const heading = create("div", "sway-lead-profile-section-heading");
        const headingCopy = create("div");
        headingCopy.appendChild(create("span", "bfa-lead-history-eyebrow", "BUSINESS OPPORTUNITY FINDER"));
        headingCopy.appendChild(create("h4", "", "Linked assessment history"));
        heading.appendChild(headingCopy);
        section.appendChild(heading);
        section.appendChild(create("p", "bfa-lead-history-loading", "Loading linked assessments…"));

        const pipelineSection = Array.from(body.querySelectorAll(".sway-lead-profile-section"))
            .find(function (node) {
                return node.textContent.includes("03 · PIPELINE");
            });
        if (pipelineSection) body.insertBefore(section, pipelineSection);
        else body.appendChild(section);

        loadLinkedAssessments(leadId)
            .then(function (rows) {
                section.querySelectorAll(".bfa-lead-history-loading").forEach(function (node) {
                    node.remove();
                });
                renderHistory(section, rows);
                modal.dataset.bfaLeadHistory = "loaded";
            })
            .catch(function (error) {
                section.querySelectorAll(".bfa-lead-history-loading").forEach(function (node) {
                    node.remove();
                });
                section.appendChild(create(
                    "p",
                    "bfa-lead-history-empty",
                    error.message || "Linked assessment history could not be loaded."
                ));
                const retry = create("button", "bfa-lead-history-retry", "Retry");
                retry.type = "button";
                retry.addEventListener("click", function () {
                    retry.disabled = true;
                    retry.textContent = "Loading…";
                    section.querySelectorAll(".bfa-lead-history-empty, .bfa-lead-history-content").forEach(function (node) {
                        node.remove();
                    });
                    loadLinkedAssessments(leadId)
                        .then(function (rows) {
                            renderHistory(section, rows);
                            modal.dataset.bfaLeadHistory = "loaded";
                        })
                        .catch(function (retryError) {
                            retry.disabled = false;
                            retry.textContent = "Retry";
                            section.appendChild(create(
                                "p",
                                "bfa-lead-history-empty",
                                retryError.message || "Linked assessment history could not be loaded."
                            ));
                        });
                });
                section.appendChild(retry);
                modal.dataset.bfaLeadHistory = "error";
            });
    }

    function scanLeadProfileModals() {
        if (!sessionVerified || !pendingLeadId) return;
        const modal = document.querySelector(".sway-lead-profile-modal:not([data-bfa-lead-history])");
        if (!modal) return;
        const leadId = pendingLeadId;
        pendingLeadId = "";
        mountLeadHistory(modal, leadId);
    }

    function start() {
        if (!document.body) return;

        document.addEventListener("click", function (event) {
            if (!sessionVerified) return;
            const target = event.target && typeof event.target.closest === "function"
                ? event.target.closest(".sway-lead-card-open[data-id]")
                : null;
            if (!target) return;
            pendingLeadId = String(target.dataset.id || "");
        }, true);

        const observer = new MutationObserver(scanLeadProfileModals);
        observer.observe(document.body, { childList: true, subtree: true });

        const ready = window.swayphicsAdminSessionReady;
        if (!ready || typeof ready.then !== "function") return;
        ready.then(async function (verified) {
            if (verified !== true) return;
            try {
                sessionVerified = await verifyAdminSession();
                if (sessionVerified) scanLeadProfileModals();
            } catch (error) {
                sessionVerified = false;
            }
        }).catch(function () {
            sessionVerified = false;
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
        start();
    }
})();
