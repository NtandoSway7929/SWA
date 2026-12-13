(() => {
    "use strict";

    const PRODUCTION_SUPABASE_CONFIG = Object.freeze({
        url: "https://sqifhribgsqfaxgtobsa.supabase.co",
        publishableKey: "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB"
    });

    function resolveSupabaseConfig(origin, injectedConfig) {
        const productionOrigins = new Set([
            "https://swayphics.co.za",
            "https://www.swayphics.co.za"
        ]);

        if (productionOrigins.has(origin)) return PRODUCTION_SUPABASE_CONFIG;
        if (!injectedConfig || typeof injectedConfig !== "object") return null;

        const urlValue = typeof injectedConfig.url === "string" ? injectedConfig.url.trim() : "";
        const publishableKey = typeof injectedConfig.publishableKey === "string"
            ? injectedConfig.publishableKey.trim()
            : "";

        try {
            const url = new URL(urlValue);
            const validProjectOrigin = url.protocol === "https:" &&
                /^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname) &&
                !url.username && !url.password && !url.port &&
                (url.pathname === "" || url.pathname === "/") &&
                !url.search && !url.hash &&
                url.origin !== PRODUCTION_SUPABASE_CONFIG.url;
            const validPublishableKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey);

            if (!validProjectOrigin || !validPublishableKey) return null;
            return Object.freeze({ url: url.origin, publishableKey });
        } catch (error) {
            return null;
        }
    }

    const runtimeSupabaseConfig = resolveSupabaseConfig(
        window.location.origin,
        window.SWAYPHICS_SUPABASE_CONFIG
    );
    const SUPABASE_URL = runtimeSupabaseConfig ? runtimeSupabaseConfig.url : "";
    const SUPABASE_PUBLISHABLE_KEY = runtimeSupabaseConfig
        ? runtimeSupabaseConfig.publishableKey
        : "";
    const ACCESS_KEY = "swayphics_admin_access_token";
    const REFRESH_KEY = "swayphics_admin_refresh_token";

    const status = document.getElementById("bfa-status");
    const app = document.getElementById("bfa-app");
    const list = document.getElementById("bfa-record-list");
    const count = document.getElementById("bfa-count");
    const search = document.getElementById("bfa-search");
    const detail = document.getElementById("bfa-detail");
    const detailPlaceholder = document.getElementById("bfa-detail-placeholder");
    const detailContent = document.getElementById("bfa-detail-content");
    const refreshButton = document.getElementById("bfa-refresh");

    if (!status || !app || !list) return;

    if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
        app.hidden = true;
        setStatus(
            "This preview has no isolated Supabase backend configuration. No assessment data was requested.",
            "error"
        );
        return;
    }

    let accessToken = localStorage.getItem(ACCESS_KEY) || "";
    let refreshToken = localStorage.getItem(REFRESH_KEY) || "";
    let refreshPromise = null;
    let assessments = [];
    let selectedId = "";
    let currentFilter = "all";

    function setStatus(message, state = "info") {
        status.hidden = !message;
        status.textContent = message;
        status.dataset.state = state;
    }

    function parseJwtExpiry(token) {
        try {
            const parts = String(token || "").split(".");
            if (parts.length !== 3) return 0;
            const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
            const padded = payload + "=".repeat((4 - payload.length % 4) % 4);
            const claims = JSON.parse(atob(padded));
            return Number(claims.exp || 0) * 1000;
        } catch (error) {
            return 0;
        }
    }

    async function refreshAdminSession(force = false) {
        accessToken = localStorage.getItem(ACCESS_KEY) || accessToken;
        refreshToken = localStorage.getItem(REFRESH_KEY) || refreshToken;

        const expiresAt = parseJwtExpiry(accessToken);
        if (!force && accessToken && expiresAt > Date.now() + 5 * 60 * 1000) return true;
        if (refreshPromise) return refreshPromise;
        if (!refreshToken) return false;

        refreshPromise = (async () => {
            try {
                const response = await fetch(
                    SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token",
                    {
                        method: "POST",
                        headers: {
                            "apikey": SUPABASE_PUBLISHABLE_KEY,
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken })
                    }
                );
                if (!response.ok) return false;
                const session = await response.json();
                if (!session || !session.access_token) return false;

                accessToken = session.access_token;
                localStorage.setItem(ACCESS_KEY, accessToken);
                if (session.refresh_token) {
                    refreshToken = session.refresh_token;
                    localStorage.setItem(REFRESH_KEY, refreshToken);
                }
                return true;
            } catch (error) {
                return false;
            } finally {
                refreshPromise = null;
            }
        })();
        return refreshPromise;
    }

    async function api(path, options = {}) {
        await refreshAdminSession(false);
        const requestOptions = { ...options };
        requestOptions.headers = {
            "apikey": SUPABASE_PUBLISHABLE_KEY,
            "Authorization": "Bearer " + (accessToken || ""),
            "Content-Type": "application/json",
            ...(options.headers || {})
        };

        let response = await fetch(SUPABASE_URL + path, requestOptions);
        if (response.status === 401 && await refreshAdminSession(true)) {
            requestOptions.headers.Authorization = "Bearer " + accessToken;
            response = await fetch(SUPABASE_URL + path, requestOptions);
        }

        const text = await response.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch (error) {
            data = null;
        }
        if (!response.ok) {
            const message = data && (data.message || data.msg || data.error)
                ? (data.message || data.msg || data.error)
                : "Request failed (" + response.status + ").";
            throw new Error(message);
        }
        return data;
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function formattedDate(value) {
        if (!value) return "Date not available";
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) return "Date not available";
        return new Intl.DateTimeFormat("en-ZA", {
            dateStyle: "medium",
            timeStyle: "short"
        }).format(date);
    }

    function displayStatus(value) {
        return String(value || "completed").replace(/_/g, " ");
    }

    function assessmentSearchText(item) {
        const report = item.report || {};
        const profile = item.business_profile || {};
        return [
            item.business_name,
            profile.business_name,
            item.industry,
            report.priority && report.priority.label,
            report.title,
            item.status
        ].join(" ").toLowerCase();
    }

    function filteredAssessments() {
        const query = String(search.value || "").trim().toLowerCase();
        return assessments.filter((item) => {
            const filterMatch = currentFilter === "all" ||
                (currentFilter === "contact_requested"
                    ? item.contact_requested === true
                    : item.status === currentFilter);
            const queryMatch = !query || assessmentSearchText(item).includes(query);
            return filterMatch && queryMatch;
        });
    }

    function renderList() {
        const visible = filteredAssessments();
        list.replaceChildren();
        count.textContent = visible.length + (visible.length === 1 ? " record" : " records");

        if (!visible.length) {
            list.appendChild(element("p", "bfa-empty",
                assessments.length ? "No assessments match this filter." : "No submitted assessments yet."));
            return;
        }

        visible.forEach((item) => {
            const report = item.report || {};
            const profile = item.business_profile || {};
            const name = item.business_name || profile.business_name || "Unnamed business";
            const priority = report.priority && report.priority.label
                ? report.priority.label
                : "Priority not provided";

            const button = element("button", "bfa-record");
            button.type = "button";
            button.dataset.assessmentId = item.id;
            button.setAttribute("aria-current", String(selectedId === item.id));

            const top = element("div", "bfa-record-top");
            top.appendChild(element("strong", "bfa-record-title", name));
            top.appendChild(element("span", "bfa-tag", displayStatus(item.status)));
            const sub = element("div", "bfa-record-sub",
                [report.industry && report.industry.label || item.industry, priority].filter(Boolean).join(" · "));
            const meta = element("div", "bfa-record-meta");
            meta.appendChild(element("span", "bfa-record-sub", formattedDate(item.submitted_at)));
            if (item.contact_requested) {
                meta.appendChild(element("span", "bfa-tag bfa-tag-contact", "Contact requested"));
            }
            button.append(top, sub, meta);
            button.addEventListener("click", () => showAssessment(item.id));
            list.appendChild(button);
        });
    }

    function addSection(parent, title, intro) {
        const section = element("section", "bfa-detail-section");
        section.appendChild(element("h3", "", title));
        if (intro) section.appendChild(element("p", "", intro));
        parent.appendChild(section);
        return section;
    }

    function addList(section, items) {
        if (!Array.isArray(items) || !items.length) {
            section.appendChild(element("p", "", "No information was recorded for this section."));
            return;
        }
        const ul = element("ul", "bfa-detail-list");
        items.forEach((item) => ul.appendChild(element("li", "", item)));
        section.appendChild(ul);
    }

    async function loadLinkedEnquiry(assessmentId) {
        const query = "/rest/v1/website_enquiries?select=id,name,business_name,email,phone,service,message,status,created_at,source,assessment_id&assessment_id=eq." +
            encodeURIComponent(assessmentId) + "&limit=1";
        const rows = await api(query);
        return Array.isArray(rows) && rows.length ? rows[0] : null;
    }

    function renderContactCard(parent, enquiry) {
        const card = element("section", "bfa-contact-card");
        card.appendChild(element("h4", "", "Contact request"));
        const grid = element("div", "bfa-contact-grid");
        const values = [
            ["Contact name", enquiry.name],
            ["Business", enquiry.business_name],
            ["Email", enquiry.email],
            ["Phone", enquiry.phone],
            ["Enquiry status", displayStatus(enquiry.status)],
            ["Received", formattedDate(enquiry.created_at)],
            ["Source", enquiry.source]
        ];
        values.forEach(([label, value]) => {
            if (!value) return;
            const cell = element("div");
            cell.appendChild(element("span", "", label));
            cell.appendChild(element("strong", "", value));
            grid.appendChild(cell);
        });
        card.appendChild(grid);
        if (enquiry.message) {
            const message = element("p", "");
            message.style.marginTop = "13px";
            message.textContent = enquiry.message;
            card.appendChild(message);
        }
        parent.appendChild(card);
    }

    function renderConversionSection(parent, item, report) {
        const section = addSection(
            parent,
            "Convert to the lead pipeline",
            "A contact request is not proof that Swayphics has already contacted this person. A new lead starts as New, with no last-contacted timestamp. Existing lead details and stages are never overwritten by linking."
        );

        if (item.lead_id) {
            section.appendChild(element("p", "bfa-conversion-success",
                "This assessment is already linked to lead " + item.lead_id + "."));
            return;
        }

        if (!item.contact_requested) {
            section.appendChild(element("p", "bfa-readonly-note",
                "No contact request was submitted. This assessment must remain an assessment record and cannot be converted into a sales lead yet."));
            return;
        }

        const status = element("p", "bfa-conversion-status",
            "Check for possible existing leads before creating a new record.");
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");

        const resultArea = element("div", "bfa-conversion-results");
        const previewButton = element("button", "bfa-conversion-primary", "Check for existing leads");
        previewButton.type = "button";
        previewButton.addEventListener("click", async () => {
            previewButton.disabled = true;
            previewButton.textContent = "Checking CRM…";
            status.textContent = "Checking exact email, phone and business-name matches.";
            resultArea.replaceChildren();

            try {
                const result = await api("/rest/v1/rpc/convert_business_assessment_to_lead", {
                    method: "POST",
                    body: JSON.stringify({
                        p_assessment_id: item.id,
                        p_action: "preview"
                    })
                });
                renderConversionPreview(result, item, report, status, resultArea);
                previewButton.textContent = "Refresh possible matches";
            } catch (error) {
                status.textContent = error.message || "Possible lead matches could not be checked.";
                previewButton.textContent = "Retry match check";
            } finally {
                previewButton.disabled = false;
            }
        });

        section.append(status, previewButton, resultArea);
    }

    function renderConversionPreview(result, item, report, status, resultArea) {
        resultArea.replaceChildren();

        if (!result || typeof result !== "object") {
            status.textContent = "The conversion check returned an unexpected response.";
            return;
        }

        if (result.status === "already_converted") {
            item.lead_id = result.lead_id;
            item.status = "converted";
            status.textContent = "This assessment is already linked to a lead.";
            renderList();
            return;
        }

        const isStaleReview = result.status === "review_required";
        if (isStaleReview) {
            status.textContent = result.message || "The possible matches changed. Review the refreshed list before proceeding.";
        } else if (result.status !== "possible_matches" && result.status !== "ready_to_create") {
            status.textContent = result.message || "This assessment is not ready for lead conversion.";
            return;
        }

        const matches = Array.isArray(result.matches) ? result.matches : [];
        const reviewedMatchIds = Array.isArray(result.match_ids)
            ? result.match_ids.filter((id) => typeof id === "string")
            : matches.map((match) => match.id).filter((id) => typeof id === "string");
        if (matches.length) {
            if (!isStaleReview) status.textContent = matches.length + " possible existing lead" +
                (matches.length === 1 ? " was" : "s were") +
                " found. Review the details before deciding what to do.";
            matches.forEach((match) => {
                const card = element("article", "bfa-match-card");
                const heading = element("div", "bfa-match-heading");
                heading.appendChild(element("strong", "", match.business_name || "Unnamed lead"));
                heading.appendChild(element("span", "bfa-tag", displayStatus(match.status)));
                card.appendChild(heading);

                const details = [
                    match.contact_name,
                    match.email,
                    match.phone,
                    match.source ? "Source: " + match.source : "",
                    Array.isArray(match.matching_reasons)
                        ? "Matched by: " + match.matching_reasons.join(", ")
                        : ""
                ].filter(Boolean);
                details.forEach((line) => card.appendChild(element("p", "", line)));

                const linkButton = element("button", "bfa-conversion-secondary", "Link this assessment to this lead");
                linkButton.type = "button";
                linkButton.addEventListener("click", () => linkToExistingLead(match, item, report, status, resultArea, linkButton));
                card.appendChild(linkButton);
                resultArea.appendChild(card);
            });
        } else if (!isStaleReview) {
            status.textContent = "No exact email, phone or business-name matches were found.";
        }

        const businessName = String(report.business_name || item.business_name || "").trim();
        const createPanel = element("div", "bfa-create-lead-panel");
        createPanel.appendChild(element("h4", "", matches.length
            ? "Create a separate new lead"
            : "Create a new lead"));

        const businessNameLabel = element(
            "label",
            "bfa-business-name-field",
            "Confirm or correct the business name for the new lead"
        );
        const businessNameInput = element("input");
        businessNameInput.type = "text";
        businessNameInput.id = "bfa-business-name-override";
        businessNameInput.maxLength = 150;
        businessNameInput.autocomplete = "organization";
        businessNameInput.placeholder = "Enter the verified business name";
        businessNameInput.value = businessName;
        businessNameLabel.appendChild(businessNameInput);
        createPanel.appendChild(businessNameLabel);
        createPanel.appendChild(element(
            "p",
            "bfa-business-name-help",
            "This value will be used for the CRM lead. If corrected, the respondent-provided name will remain in the lead notes for reference."
        ));

        if (matches.length) {
            createPanel.appendChild(element("p", "bfa-match-warning",
                "A possible existing lead was found. Creating a separate record may duplicate that business. Only continue when you have reviewed the matches and confirmed a separate lead is appropriate."));
        }

        const createButton = element("button", "bfa-conversion-primary",
            matches.length ? "Create a separate new lead anyway" : "Create new lead");
        createButton.type = "button";
        createButton.addEventListener("click", async () => {
            const overrideInput = createPanel.querySelector("#bfa-business-name-override");
            const override = overrideInput ? String(overrideInput.value || "").trim() : null;
            if (overrideInput && override.length < 2) {
                status.textContent = "Enter a business name before creating the lead.";
                overrideInput.focus();
                return;
            }

            const confirmation = matches.length
                ? "Possible existing lead matches were found. Are you sure this should be a separate new lead?"
                : "Create a new lead with status New? This will not mark the respondent as contacted.";
            if (!window.confirm(confirmation)) return;

            createButton.disabled = true;
            createButton.textContent = "Creating lead…";
            status.textContent = "Creating the lead and linking the assessment.";
            try {
                const converted = await api("/rest/v1/rpc/convert_business_assessment_to_lead", {
                    method: "POST",
                    body: JSON.stringify({
                        p_assessment_id: item.id,
                        p_action: "create_new",
                        p_business_name_override: override || null,
                        p_confirm_create_new: true,
                        p_confirmed_match_ids: reviewedMatchIds
                    })
                });
                handleConversionResult(converted, item, status, resultArea, report);
            } catch (error) {
                status.textContent = error.message || "The new lead could not be created.";
            } finally {
                createButton.disabled = false;
                createButton.textContent = "Create new lead";
            }
        });
        createPanel.appendChild(createButton);
        resultArea.appendChild(createPanel);
    }

    async function linkToExistingLead(match, item, report, status, resultArea, button) {
        if (!match || !match.id) return;
        if (!window.confirm(
            "Link this assessment to " + (match.business_name || "the selected lead") +
            "? Existing lead details, source and status will remain unchanged."
        )) return;

        button.disabled = true;
        button.textContent = "Linking…";
        status.textContent = "Linking the assessment to the selected existing lead.";
        try {
            const result = await api("/rest/v1/rpc/convert_business_assessment_to_lead", {
                method: "POST",
                body: JSON.stringify({
                    p_assessment_id: item.id,
                    p_action: "link_existing",
                    p_existing_lead_id: match.id
                })
            });
            handleConversionResult(result, item, status, resultArea, report);
        } catch (error) {
            status.textContent = error.message || "The assessment could not be linked.";
            button.disabled = false;
            button.textContent = "Retry linking";
        }
    }

    function handleConversionResult(result, item, status, resultArea, report) {
        if (!result || typeof result !== "object") {
            status.textContent = "The conversion service returned an unexpected response.";
            return;
        }
        if (result.status === "created" || result.status === "linked_existing" || result.status === "already_converted") {
            item.lead_id = result.lead_id;
            item.status = "converted";
            status.textContent = result.status === "created"
                ? "New lead created with status New. No contact timestamp was added."
                : result.status === "linked_existing"
                    ? "Assessment linked. The existing lead's details, source and status were preserved."
                    : "This assessment is already linked to a lead.";
            resultArea.replaceChildren(element("p", "bfa-conversion-success",
                "Lead reference: " + result.lead_id));
            renderList();
            return;
        }
        if (result.status === "review_required") {
            renderConversionPreview(result, item, report, status, resultArea);
            return;
        }
        if (result.status === "business_name_required") {
            status.textContent = result.message || "Enter the verified business name and try again.";
            return;
        }
        if (result.status === "lead_not_a_matching_candidate") {
            status.textContent = result.message || "That lead no longer matches. Refresh the match list.";
            return;
        }
        status.textContent = result.message || "The lead conversion could not be completed.";
    }


    function inspectionTimestamp(value) {
        if (!value) return "Not recorded";
        return formattedDate(value);
    }

    function inspectionSourceLabel(row) {
        if (row.source_type === "website") return "Business website";
        if (row.source_type === "google_business_profile") return "Google Business Profile";
        const platform = String(row.platform || "social").replace(/_/g, " ");
        return platform.charAt(0).toUpperCase() + platform.slice(1) + " profile";
    }

    function safeExternalLink(parent, value, label) {
        if (typeof value !== "string" || !value.trim()) return;
        try {
            const url = new URL(value);
            if (!["https:", "http:"].includes(url.protocol)) return;
            const link = element("a", "bfa-inspection-link", label || url.hostname);
            link.href = url.toString();
            link.target = "_blank";
            link.rel = "noopener noreferrer nofollow";
            parent.appendChild(link);
        } catch (error) {
            // Invalid stored URLs are not rendered as links.
        }
    }

    function inspectionStatusLabel(value) {
        return String(value || "unknown").replace(/_/g, " ");
    }

    function manualEvidenceUrl(value) {
        if (typeof value !== "string" || !value.trim()) return null;
        try {
            const url = new URL(value.trim());
            // DNS root dots are equivalent to the same hostname without one.
            // Canonicalise before blocking local/internal destinations.
            const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
            url.hostname = hostname;
            if (!["https:", "http:"].includes(url.protocol) ||
                url.username || url.password ||
                !hostname.includes(".") ||
                hostname.includes(":") ||
                /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) ||
                ["localhost", "metadata.google.internal", "metadata.google"].includes(hostname) ||
                hostname.endsWith(".localhost") ||
                hostname.endsWith(".local") ||
                hostname.endsWith(".internal") ||
                hostname.endsWith(".test") ||
                hostname.endsWith(".home.arpa") ||
                hostname.endsWith(".lan") ||
                hostname.endsWith(".corp") ||
                hostname.endsWith(".home") ||
                hostname.endsWith(".intranet") ||
                (url.port && !["80", "443"].includes(url.port))) {
                return null;
            }
            url.hash = "";
            // Query strings are removed for all manual links. This prevents session,
            // tracking and token parameters from being carried into the evidence ledger.
            url.search = "";
            return url.toString();
        } catch (error) {
            return null;
        }
    }

    function manualSourcePlatform(value) {
        try {
            const hostname = new URL(value).hostname.toLowerCase();
            if (/(^|\.)instagram\.com$/.test(hostname)) return "instagram";
            if (/(^|\.)facebook\.com$/.test(hostname)) return "facebook";
            if (/(^|\.)tiktok\.com$/.test(hostname)) return "tiktok";
            if (/(^|\.)linkedin\.com$/.test(hostname)) return "linkedin";
            return null;
        } catch (error) {
            return null;
        }
    }

    function isManualGoogleBusinessUrl(value) {
        try {
            const url = new URL(value);
            const host = url.hostname.toLowerCase();
            const googleDomain = /(^|\.)google\.(?:com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/i.test(host);
            return host === "maps.app.goo.gl" || host === "g.page" ||
                googleDomain && (host.startsWith("maps.") || /^\/maps(?:\/|$)/i.test(url.pathname));
        } catch (error) {
            return false;
        }
    }

    function renderManualEvidenceCard(parent, row, assessment, options = {}) {
        const card = element("article", "bfa-inspection-evidence");
        const heading = element("div", "bfa-inspection-evidence-heading");
        heading.appendChild(element("strong", "", inspectionSourceLabel(row)));
        heading.appendChild(element("span", "bfa-inspection-status", inspectionStatusLabel(row.source_status)));
        card.appendChild(heading);

        card.appendChild(element("p", "bfa-inspection-meta",
            "Identity match: " + inspectionStatusLabel(row.identity_match_status || "not_checked") +
            " · Reviewed: " + inspectionTimestamp(row.observed_at || row.created_at)));
        if (row.source_title) card.appendChild(element("h4", "bfa-inspection-title", row.source_title));
        const safeUrl = manualEvidenceUrl(row.source_url);
        if (safeUrl && options.hideSourceLinks !== true) {
            safeExternalLink(card, safeUrl, "Open reviewed public page");
        } else if (safeUrl) {
            card.appendChild(element("p", "bfa-inspection-meta",
                "Source link hidden while consent withdrawal is recorded."));
        }

        if (row.supersedes_evidence_id) {
            card.appendChild(element("p", "bfa-inspection-meta",
                "Correction to an earlier evidence record."));
        }
        if (row.correction_reason) {
            card.appendChild(element("p", "bfa-inspection-excerpt",
                "Correction reason: " + row.correction_reason));
        }
        if (options.supersededIds && options.supersededIds.has(row.id)) {
            card.appendChild(element("p", "bfa-inspection-notice",
                "A later evidence record corrects this entry. It remains in the audit history until its scheduled expiry."));
        }

        const observations = row.observations && typeof row.observations === "object"
            ? row.observations : {};
        const labels = [
            ["business_name_visible", "Business name visible"],
            ["location_visible", "Location visible"],
            ["services_visible", "Services or products visible"],
            ["pricing_visible", "Pricing visible"],
            ["contact_route_visible", "Contact route visible"],
            ["booking_route_visible", "Booking or ordering route visible"]
        ];
        const observed = labels.filter(([key]) => observations[key] === true).map(([, label]) => label);
        if (observed.length) {
            const list = element("ul", "bfa-inspection-observations");
            observed.forEach((label) => list.appendChild(element("li", "", label)));
            card.appendChild(list);
        }
        if (row.evidence_notes) {
            card.appendChild(element("p", "bfa-inspection-excerpt", row.evidence_notes));
        }
        if (Array.isArray(row.identity_match_basis) && row.identity_match_basis.length) {
            const basis = element("ul", "bfa-inspection-basis");
            row.identity_match_basis.forEach((item) => basis.appendChild(element("li", "", String(item))));
            card.appendChild(basis);
        }
        card.appendChild(element("p", "bfa-inspection-meta",
            "Recorded by an authorised Swayphics administrator. The review timestamp is assigned by the database."));
        if (row.expires_at) {
            card.appendChild(element("p", "bfa-inspection-meta",
                "Scheduled evidence expiry: " + inspectionTimestamp(row.expires_at)));
        }

        const holdActive = row.retention_hold_until &&
            new Date(row.retention_hold_until).getTime() > Date.now();
        const holdExpired = Boolean(row.retention_hold_until) && !holdActive;
        const holdPanel = element("div", "bfa-retention-panel");
        holdPanel.appendChild(element("strong", "", holdActive
            ? "Temporary retention hold active"
            : holdExpired ? "Recorded retention hold has expired" : "No retention hold"));
        if (row.retention_hold_until) {
            holdPanel.appendChild(element("p", "bfa-inspection-meta",
                "Hold expiry: " + inspectionTimestamp(row.retention_hold_until)));
        }
        if (row.retention_hold_reason) {
            holdPanel.appendChild(element("p", "bfa-inspection-meta",
                "Hold reason: " + row.retention_hold_reason));
        }
        const history = options.retentionEventsByEvidence &&
            options.retentionEventsByEvidence[row.id] || [];
        history.forEach((event) => {
            holdPanel.appendChild(element("p", "bfa-inspection-meta",
                (event.action === "hold_released" ? "Hold released" : "Hold set") +
                " · " + inspectionTimestamp(event.performed_at) +
                " · Admin ID: " + String(event.performed_by || "not recorded") +
                " · " + event.reason));
        });

        const holdForm = element("form", "bfa-retention-form");
        holdForm.id = "bfa-retention-form-" + row.id;
        if (holdActive) {
            const releaseReason = appendManualInput(
                holdForm, "Reason for releasing this hold (20–500 characters)", "text", "", 500
            );
            releaseReason.id = "bfa-retention-release-reason-" + row.id;
            releaseReason.setAttribute("aria-label", "Reason for releasing this hold (20–500 characters)");
            releaseReason.minLength = 20;
            const releaseButton = element("button", "bfa-inspection-secondary", "Release retention hold");
            releaseButton.id = "bfa-retention-release-" + row.id;
            releaseButton.type = "submit";
            holdForm.appendChild(releaseButton);
            holdForm.addEventListener("submit", async (event) => {
                event.preventDefault();
                if (releaseReason.value.trim().length < 20) {
                    holdPanel.appendChild(element("p", "bfa-inspection-message",
                        "Enter a release reason of at least 20 characters."));
                    return;
                }
                releaseButton.disabled = true;
                try {
                    await api("/rest/v1/rpc/release_business_assessment_manual_evidence_retention_hold", {
                        method: "POST",
                        body: JSON.stringify({
                            p_evidence_id: row.id,
                            p_reason: releaseReason.value.trim()
                        })
                    });
                    await replaceManualEvidenceSection(parent.parentNode, parent, assessment);
                } catch (error) {
                    releaseButton.disabled = false;
                    holdPanel.appendChild(element("p", "bfa-inspection-message",
                        error.message || "The hold could not be released."));
                }
            });
        } else {
            const until = appendManualInput(
                holdForm, "Hold until", "datetime-local", "", 0
            );
            until.id = "bfa-retention-until-" + row.id;
            until.setAttribute("aria-label", "Retention hold expiry date and time");
            until.required = true;
            const reason = appendManualInput(
                holdForm, "Reason for retention hold (20–500 characters)", "text", "", 500
            );
            reason.id = "bfa-retention-reason-" + row.id;
            reason.setAttribute("aria-label", "Reason for retention hold (20–500 characters)");
            reason.required = true;
            reason.minLength = 20;
            const setButton = element("button", "bfa-inspection-secondary", "Set retention hold");
            setButton.id = "bfa-retention-set-" + row.id;
            setButton.type = "submit";
            holdForm.appendChild(setButton);
            holdForm.addEventListener("submit", async (event) => {
                event.preventDefault();
                if (!until.value || reason.value.trim().length < 20) {
                    holdPanel.appendChild(element("p", "bfa-inspection-message",
                        "Enter a future expiry and a reason of at least 20 characters."));
                    return;
                }
                const expiry = new Date(until.value);
                if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
                    holdPanel.appendChild(element("p", "bfa-inspection-message",
                        "The hold expiry must be in the future."));
                    return;
                }
                setButton.disabled = true;
                try {
                    await api("/rest/v1/rpc/set_business_assessment_manual_evidence_retention_hold", {
                        method: "POST",
                        body: JSON.stringify({
                            p_evidence_id: row.id,
                            p_hold_until: expiry.toISOString(),
                            p_reason: reason.value.trim()
                        })
                    });
                    await replaceManualEvidenceSection(parent.parentNode, parent, assessment);
                } catch (error) {
                    setButton.disabled = false;
                    holdPanel.appendChild(element("p", "bfa-inspection-message",
                        error.message || "The hold could not be set."));
                }
            });
        }
        holdPanel.appendChild(holdForm);
        card.appendChild(holdPanel);
        parent.appendChild(card);
    }

    function appendManualSelect(form, labelText, options, selectedValue, className) {
        const label = element("label", "bfa-manual-field", labelText);
        const select = element("select", className || "");
        select.required = true;
        options.forEach(([value, labelText]) => {
            const option = element("option", "", labelText);
            option.value = value;
            select.appendChild(option);
        });
        select.value = selectedValue;
        label.appendChild(select);
        form.appendChild(label);
        return select;
    }

    function appendManualInput(form, labelText, type, value, maxLength) {
        const label = element("label", "bfa-manual-field", labelText);
        const input = element("input");
        input.type = type || "text";
        input.value = value || "";
        if (maxLength) input.maxLength = maxLength;
        label.appendChild(input);
        form.appendChild(label);
        return input;
    }

    async function renderManualEvidenceSection(parent, item) {
        const section = addSection(
            parent,
            "Manual public-presence review",
            "An authorised Swayphics administrator can review a supplied public link directly in their browser and record a short observation. No search engine, crawler, scraper or AI provider is used."
        );
        const profile = item.business_profile || {};
        const presence = profile.public_presence || {};
        const manualConsentVersion = "bof-public-presence-manual-v2";
        const hasCurrentManualConsent = presence.inspection_consent === true &&
            presence.inspection_consent_version === manualConsentVersion;

        // Check the immutable withdrawal ledger before deciding whether the current
        // consent snapshot permits new reviews. A changed or expired consent flag
        // must not hide a previously verified withdrawal from the admin audit view.
        const withdrawalRows = await api(
            "/rest/v1/business_assessment_manual_evidence_withdrawals?select=id,request_channel,request_reference,recorded_by,recorded_at&assessment_id=eq." +
            encodeURIComponent(item.id) + "&limit=1"
        );
        const evidenceHistoryQuery =
            "/rest/v1/business_assessment_manual_evidence?select=id,source_type,platform,source_status,source_url,source_title,observations,evidence_notes,identity_match_status,identity_match_basis,captured_by,observed_at,created_at,expires_at,retention_hold_until,retention_hold_reason,retention_hold_set_at,retention_hold_set_by,supersedes_evidence_id,correction_reason&assessment_id=eq." +
            encodeURIComponent(item.id) + "&order=created_at.desc&limit=50";
        const readEvidenceHistory = async () => {
            const rows = await api(evidenceHistoryQuery);
            return Array.isArray(rows) ? rows : [];
        };
        const renderEvidenceHistory = async (rows, hideSourceLinks) => {
            const supersededIds = new Set(rows.map((row) => row.supersedes_evidence_id).filter(Boolean));
            let eventsByEvidence = {};
            if (rows.length) {
                const events = await api(
                    "/rest/v1/business_assessment_manual_evidence_retention_events?select=evidence_id,action,hold_until,reason,performed_at,performed_by&assessment_id=eq." +
                    encodeURIComponent(item.id) + "&order=performed_at.desc&limit=100"
                );
                (Array.isArray(events) ? events : []).forEach((event) => {
                    if (!eventsByEvidence[event.evidence_id]) eventsByEvidence[event.evidence_id] = [];
                    eventsByEvidence[event.evidence_id].push(event);
                });
            }
            rows.forEach((row) => renderManualEvidenceCard(section, row, item, {
                hideSourceLinks: hideSourceLinks === true,
                supersededIds,
                retentionEventsByEvidence: eventsByEvidence
            }));
            return supersededIds;
        };

        if (Array.isArray(withdrawalRows) && withdrawalRows.length) {
            const withdrawal = withdrawalRows[0];
            section.appendChild(element("p", "bfa-inspection-notice",
                "A verified consent withdrawal was recorded on " + inspectionTimestamp(withdrawal.recorded_at) +
                " through " + String(withdrawal.request_channel || "the recorded contact route") +
                ". Manual public-presence review is disabled for this assessment. Do not open supplied links or add evidence."));
            const historicalRows = await readEvidenceHistory();
            await renderEvidenceHistory(historicalRows, true);
            section.appendChild(element("p", "bfa-inspection-meta",
                "Historical evidence remains subject to its scheduled retention and any separately verified access, correction or deletion request. Recording withdrawal does not automatically delete existing evidence or the assessment."));
            return;
        }

        if (!hasCurrentManualConsent) {
            section.appendChild(element("p", "bfa-inspection-notice",
                "No current manual-review permission is recorded for this assessment. New manual review is disabled. Earlier automated-provider consent does not authorise this manual process."));

            const historicalRows = await readEvidenceHistory();
            await renderEvidenceHistory(historicalRows, true);
            section.appendChild(element("p", "bfa-inspection-meta",
                historicalRows.length
                    ? "Previously recorded evidence is shown for authorised audit and privacy-request handling only. Source links are hidden and no new evidence can be added. Historical entries remain subject to their retention schedule and any separately verified access, correction or deletion request."
                    : "No previous manual-evidence records were found. No source links were opened and no new evidence can be added without current manual-review permission."));
            return;
        }

        const sourceLinks = element("div", "bfa-inspection-requested-sources");
        sourceLinks.appendChild(element("span", "bfa-inspection-request-label", "Public links supplied"));
        const supplied = [
            ["website", presence.website_url],
            ["google_business_profile", presence.google_business_profile_url],
            ...(Array.isArray(presence.social_profile_urls)
                ? presence.social_profile_urls.map((entry) => ["social_profile", entry && entry.url])
                : [])
        ].filter(([, url]) => Boolean(url));
        if (supplied.length) {
            supplied.forEach(([sourceType, url]) => {
                const safeUrl = manualEvidenceUrl(url);
                if (safeUrl) {
                    safeExternalLink(sourceLinks, safeUrl,
                        sourceType === "website" ? "Business website" :
                            sourceType === "google_business_profile" ? "Google Business Profile" : "Social profile");
                }
            });
        } else {
            sourceLinks.appendChild(element("p", "", "No website or profile URL was supplied. This workflow does not search for missing links."));
        }
        sourceLinks.appendChild(element("p", "bfa-inspection-meta",
            "Opening a link uses this browser profile. Before opening, use a dedicated profile signed out of the destination platform. This profile is not a network sandbox and does not stop a public-looking host from resolving to or redirecting into a private/local network. Stop if the destination or redirect is unexpected; use an environment isolated from private networks when a destination is uncertain. The destination and resources it loads may receive the administrator's IP address and normal browser/device request metadata. Any cookies or session identifiers already stored for those domains may also be sent. The URL is not routed through a separate search, crawl, scrape or AI service."));
        section.appendChild(sourceLinks);

        const evidenceRows = await readEvidenceHistory();
        const supersededIds = await renderEvidenceHistory(evidenceRows, false);
        if (!evidenceRows.length) {
            section.appendChild(element("p", "bfa-inspection-notice",
                "No administrator-entered public evidence has been recorded for this assessment."));
        }

        const withdrawalForm = element("form", "bfa-manual-evidence-form");
        withdrawalForm.appendChild(element("h4", "", "Record a verified consent withdrawal"));
        withdrawalForm.appendChild(element("p", "bfa-inspection-meta",
            "Use this only after verifying that the requester is the respondent or an authorised representative. This permanently disables further manual review for this assessment. It does not delete historical evidence or the assessment. Do not store identity-document copies, full messages or personal details in this record."));
        const withdrawalChannel = appendManualSelect(withdrawalForm, "Request received through", [
            ["email", "Email"],
            ["whatsapp", "WhatsApp"],
            ["phone", "Phone call"],
            ["in_person", "In person"],
            ["other", "Other"]
        ], "email");
        const verificationMethod = appendManualSelect(withdrawalForm, "How was identity or authority verified?", [
            ["reply_to_assessment_email", "Reply from the assessment email address"],
            ["callback_to_assessment_number", "Callback to the phone number supplied with the assessment"],
            ["verified_existing_client_channel", "Existing verified client communication channel"],
            ["other", "Other documented method"]
        ], "reply_to_assessment_email");
        const requestReference = appendManualInput(withdrawalForm, "Internal case reference (optional)", "text", "", 120);
        requestReference.placeholder = "Reference only. Do not paste the original message or contact details.";
        const verificationLabel = element("label", "bfa-manual-check");
        const verificationCheckbox = element("input");
        verificationCheckbox.type = "checkbox";
        verificationCheckbox.required = true;
        verificationLabel.appendChild(verificationCheckbox);
        verificationLabel.appendChild(document.createTextNode("I confirm that I verified the requester's identity and authority."));
        withdrawalForm.appendChild(verificationLabel);
        const withdrawalSubmit = element("button", "bfa-inspection-secondary", "Record withdrawal and disable review");
        withdrawalSubmit.type = "submit";
        withdrawalForm.appendChild(withdrawalSubmit);
        const withdrawalMessage = element("p", "bfa-inspection-message");
        withdrawalMessage.setAttribute("role", "status");
        withdrawalForm.appendChild(withdrawalMessage);
        withdrawalForm.addEventListener("submit", async (event) => {
            event.preventDefault();
            withdrawalMessage.textContent = "";
            if (!verificationCheckbox.checked) {
                withdrawalMessage.textContent = "Verify the requester's identity and authority before recording a withdrawal.";
                return;
            }
            withdrawalSubmit.disabled = true;
            withdrawalSubmit.textContent = "Recording…";
            try {
                const user = await api("/auth/v1/user");
                if (!user || !user.id) throw new Error("Your administrator identity could not be verified. Sign in again.");
                await api("/rest/v1/business_assessment_manual_evidence_withdrawals", {
                    method: "POST",
                    headers: { "Prefer": "return=minimal" },
                    body: JSON.stringify({
                        assessment_id: item.id,
                        consent_version: manualConsentVersion,
                        request_channel: withdrawalChannel.value,
                        verification_method: verificationMethod.value,
                        request_reference: requestReference.value.trim() || null,
                        identity_verified: true,
                        recorded_by: user.id
                    })
                });
                withdrawalMessage.textContent = "Withdrawal recorded. Further manual review is now blocked for this assessment.";
                await replaceManualEvidenceSection(parent, section, item);
            } catch (error) {
                withdrawalMessage.textContent = error.message || "The withdrawal record could not be saved.";
                withdrawalSubmit.disabled = false;
                withdrawalSubmit.textContent = "Record withdrawal and disable review";
            }
        });
        section.appendChild(withdrawalForm);

        const form = element("form", "bfa-manual-evidence-form");
        const formHeading = element("h4", "", "Add a manual evidence record");
        form.appendChild(formHeading);
        form.appendChild(element("p", "bfa-inspection-meta",
            "Use only a public page you can review directly. Open it from a dedicated browser profile signed out of the destination platform; this link opens in the current profile and does not isolate its cookies or sign-in state. The profile is not a network sandbox: a public-looking host can still resolve to or redirect into a private/local network. Stop if the destination or redirect is unexpected; use an environment isolated from private networks when uncertain. Do not sign in, complete a CAPTCHA, bypass a paywall, or paste page contents, private messages, customer details or information about unrelated individuals."));

        const sourceType = appendManualSelect(form, "Source group", [
            ["website", "Business website"],
            ["google_business_profile", "Google Business Profile"],
            ["social_profile", "Social profile"]
        ], "website");
        const initialSocial = Array.isArray(presence.social_profile_urls)
            ? presence.social_profile_urls.find((entry) => entry && entry.platform) : null;
        const platform = appendManualSelect(form, "Platform", [
            ["instagram", "Instagram"],
            ["facebook", "Facebook"],
            ["tiktok", "TikTok"],
            ["linkedin", "LinkedIn"]
        ], initialSocial ? initialSocial.platform : "instagram", "bfa-manual-platform");
        const sourceStatus = appendManualSelect(form, "Review status", [
            ["observed", "Reviewed: public information observed"],
            ["needs_admin_review", "Needs further identity review"],
            ["unavailable", "Link unavailable"],
            ["not_supplied", "No public link supplied"]
        ], "observed");
        const urlInput = appendManualInput(form, "Public page URL", "url", presence.website_url || "", 2048);
        const titleInput = appendManualInput(form, "Page or profile title", "text", "", 250);
        const correctionCandidates = evidenceRows.filter((row) => !supersededIds.has(row.id));
        const correctionOptions = [["", "New observation"]];
        correctionCandidates.forEach((row) => {
            correctionOptions.push([
                row.id,
                "Correct " + inspectionSourceLabel(row) + " · " + inspectionTimestamp(row.created_at)
            ]);
        });
        const correctionTarget = appendManualSelect(
            form,
            "Correct an earlier evidence record (optional)",
            correctionOptions,
            ""
        );
        // This select is optional: its empty "New observation" option must remain valid.
        correctionTarget.required = false;
        const correctionReasonLabel = element("label", "bfa-manual-field", "Reason for correction");
        const correctionReasonInput = element("textarea");
        correctionReasonInput.maxLength = 500;
        correctionReasonInput.rows = 2;
        correctionReasonInput.placeholder = "Explain what was inaccurate and what this entry corrects.";
        correctionReasonLabel.appendChild(correctionReasonInput);
        correctionReasonLabel.hidden = true;
        form.appendChild(correctionReasonLabel);
        correctionTarget.addEventListener("change", () => {
            const correcting = Boolean(correctionTarget.value);
            correctionReasonLabel.hidden = !correcting;
            correctionReasonInput.required = correcting;
            if (!correcting) correctionReasonInput.value = "";
        });

        const observationsWrap = element("fieldset", "bfa-manual-observations");
        observationsWrap.appendChild(element("legend", "", "Visible information"));
        const observationFields = [
            ["business_name_visible", "Business name visible"],
            ["location_visible", "Location visible"],
            ["services_visible", "Services or products visible"],
            ["pricing_visible", "Pricing visible"],
            ["contact_route_visible", "Contact route visible"],
            ["booking_route_visible", "Booking or ordering route visible"]
        ];
        const observationInputs = {};
        observationFields.forEach(([key, labelText]) => {
            const label = element("label", "bfa-manual-check");
            const checkbox = element("input");
            checkbox.type = "checkbox";
            observationInputs[key] = checkbox;
            label.appendChild(checkbox);
            label.appendChild(document.createTextNode(labelText));
            observationsWrap.appendChild(label);
        });
        form.appendChild(observationsWrap);

        const identityStatus = appendManualSelect(form, "Business identity assessment", [
            ["confirmed", "Confirmed"],
            ["ambiguous", "Ambiguous"],
            ["rejected", "Does not appear to be the same business"],
            ["not_checked", "Not checked"]
        ], "not_checked");
        const basisLabel = element("label", "bfa-manual-field", "Why was this identity status selected?");
        const basisInput = element("textarea");
        basisInput.maxLength = 1000;
        basisInput.rows = 2;
        basisInput.placeholder = "Record the specific public signals supporting the decision.";
        basisLabel.appendChild(basisInput);
        form.appendChild(basisLabel);

        const notesLabel = element("label", "bfa-manual-field", "Short observation");
        const notesInput = element("textarea");
        notesInput.maxLength = 1000;
        notesInput.rows = 4;
        notesInput.required = true;
        notesInput.placeholder = "Describe only what you directly observed. Do not paste full page text.";
        notesLabel.appendChild(notesInput);
        form.appendChild(notesLabel);

        const openRow = element("div", "bfa-manual-open-row");
        const openSource = element("button", "bfa-inspection-secondary", "Open page in a new tab");
        openSource.type = "button";
        openSource.addEventListener("click", () => {
            const safeUrl = manualEvidenceUrl(urlInput.value);
            if (!safeUrl) {
                formMessage.textContent = "Enter a valid public HTTP or HTTPS page URL first.";
                return;
            }
            window.open(safeUrl, "_blank", "noopener,noreferrer");
        });
        openRow.appendChild(openSource);
        form.appendChild(openRow);

        const submit = element("button", "bfa-inspection-primary", "Save manual evidence");
        submit.type = "submit";
        form.appendChild(submit);
        const formMessage = element("p", "bfa-inspection-message");
        formMessage.setAttribute("role", "status");
        form.appendChild(formMessage);

        const defaultUrls = {
            website: presence.website_url || "",
            google_business_profile: presence.google_business_profile_url || "",
            social_profile: initialSocial ? initialSocial.url || "" : ""
        };
        const socialUrlForPlatform = (selectedPlatform) => {
            const entry = Array.isArray(presence.social_profile_urls)
                ? presence.social_profile_urls.find((item) => item && item.platform === selectedPlatform) : null;
            return entry && entry.url ? entry.url : "";
        };
        const updateFormVisibility = () => {
            const social = sourceType.value === "social_profile";
            platform.closest("label").hidden = !social;
            const notSupplied = sourceStatus.value === "not_supplied";
            urlInput.disabled = notSupplied;
            titleInput.disabled = notSupplied;
            openSource.disabled = notSupplied;
            if (notSupplied) {
                urlInput.value = "";
                titleInput.value = "";
                notesInput.value = "No public link was supplied. No search or external page lookup was performed.";
                notesInput.disabled = true;
                identityStatus.value = "not_checked";
                identityStatus.disabled = true;
                basisInput.value = "";
                basisInput.disabled = true;
                Object.values(observationInputs).forEach((input) => {
                    input.checked = false;
                    input.disabled = true;
                });
            } else {
                notesInput.disabled = false;
                identityStatus.disabled = false;
                basisInput.disabled = false;
                Object.values(observationInputs).forEach((input) => { input.disabled = false; });
            }
        };
        sourceType.addEventListener("change", () => {
            if (sourceType.value === "social_profile") {
                urlInput.value = socialUrlForPlatform(platform.value) || defaultUrls.social_profile;
            } else {
                urlInput.value = defaultUrls[sourceType.value] || "";
            }
            updateFormVisibility();
        });
        platform.addEventListener("change", () => {
            if (sourceType.value === "social_profile") {
                urlInput.value = socialUrlForPlatform(platform.value);
            }
        });
        sourceStatus.addEventListener("change", updateFormVisibility);
        updateFormVisibility();

        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            formMessage.textContent = "";
            const statusValue = sourceStatus.value;
            const safeUrl = statusValue === "not_supplied" ? null : manualEvidenceUrl(urlInput.value);
            if (statusValue !== "not_supplied" && !safeUrl) {
                formMessage.textContent = "Enter a valid public HTTP or HTTPS page URL. Private, local, IP-address and credential-bearing URLs are not accepted.";
                return;
            }
            if (safeUrl && sourceType.value === "website" &&
                (manualSourcePlatform(safeUrl) || isManualGoogleBusinessUrl(safeUrl))) {
                formMessage.textContent = "Use the dedicated Google Business Profile or social-profile source group for that link.";
                return;
            }
            if (safeUrl && sourceType.value === "google_business_profile" &&
                !isManualGoogleBusinessUrl(safeUrl)) {
                formMessage.textContent = "The Google Business Profile source must be a Google Maps or Google Business Profile link.";
                return;
            }
            if (safeUrl && sourceType.value === "social_profile" &&
                manualSourcePlatform(safeUrl) !== platform.value) {
                formMessage.textContent = "Choose the social platform that matches the public page URL.";
                return;
            }
            if (statusValue !== "not_supplied" && !notesInput.value.trim()) {
                formMessage.textContent = "Enter a short note describing what you directly observed.";
                return;
            }
            if (statusValue !== "observed" && identityStatus.value === "confirmed") {
                formMessage.textContent = "A confirmed identity requires a reviewed source marked as observed.";
                return;
            }
            if (statusValue === "not_supplied" && identityStatus.value !== "not_checked") {
                formMessage.textContent = "A source that was not supplied must remain not checked.";
                return;
            }
            if (correctionTarget.value && correctionReasonInput.value.trim().length < 20) {
                formMessage.textContent = "Explain the correction in at least 20 characters.";
                return;
            }

            submit.disabled = true;
            submit.textContent = "Saving…";
            try {
                const user = await api("/auth/v1/user");
                if (!user || !user.id) throw new Error("Your administrator identity could not be verified. Sign in again.");
                const matchBasis = basisInput.value.split(/\r?\n/)
                    .map((value) => value.trim()).filter(Boolean).slice(0, 10);
                const observations = {};
                Object.entries(observationInputs).forEach(([key, input]) => {
                    observations[key] = input.checked;
                });
                const row = {
                    assessment_id: item.id,
                    source_type: sourceType.value,
                    platform: sourceType.value === "website" ? "website" :
                        sourceType.value === "google_business_profile" ? "google_maps" : platform.value,
                    source_status: statusValue,
                    source_url: safeUrl,
                    source_title: statusValue === "not_supplied" ? null : (titleInput.value.trim() || null),
                    observations,
                    evidence_notes: notesInput.value.trim(),
                    identity_match_status: identityStatus.value,
                    identity_match_basis: matchBasis,
                    consent_version: manualConsentVersion,
                    captured_by: user.id,
                    supersedes_evidence_id: correctionTarget.value || null,
                    correction_reason: correctionTarget.value ? correctionReasonInput.value.trim() : null
                };
                await api("/rest/v1/business_assessment_manual_evidence", {
                    method: "POST",
                    headers: { "Prefer": "return=minimal" },
                    body: JSON.stringify(row)
                });
                formMessage.textContent = "Manual evidence saved. The record is append-only and attributed to your administrator account.";
                await replaceManualEvidenceSection(parent, section, item);
            } catch (error) {
                formMessage.textContent = error.message || "The manual evidence record could not be saved.";
                submit.disabled = false;
                submit.textContent = "Save manual evidence";
            }
        });
        section.appendChild(form);
    }

    async function replaceManualEvidenceSection(parent, oldSection, item) {
        const nextSibling = oldSection.nextSibling;
        await renderManualEvidenceSection(parent, item);
        const replacement = parent.lastElementChild;
        if (!replacement || replacement === oldSection) {
            throw new Error("The manual evidence panel could not be refreshed.");
        }
        parent.insertBefore(replacement, nextSibling);
        oldSection.remove();
    }

    const submittedAnswerLabels = {
        industry: {
            beauty_personal_care: "Beauty & personal care",
            food_beverage: "Food & beverage",
            retail_ecommerce: "Retail & e-commerce",
            professional_services: "Professional services",
            trades_construction: "Trades & construction",
            education_training: "Education & training",
            events_entertainment: "Events & entertainment",
            other: "Another type of business"
        },
        discovery: {
            instagram: "Instagram",
            facebook: "Facebook",
            tiktok: "TikTok",
            google_business: "Google Business Profile",
            website: "Business website",
            no_website: "I don't currently have a website",
            directories: "Online directories or marketplaces",
            referrals: "Referrals or word of mouth",
            walk_ins: "Walk-ins or a physical location",
            no_online_presence: "I don't currently have an online presence"
        },
        contactMethods: {
            whatsapp: "WhatsApp",
            phone: "Phone calls",
            social_dm: "Instagram or Facebook messages",
            website_form: "Website enquiry form",
            booking_tool: "Online booking or appointment tool",
            online_checkout: "Online store or checkout",
            email: "Email",
            marketplace: "Marketplace or delivery platform",
            in_person: "In person or walk-in",
            other: "Another way"
        },
        friction: {
            missed_followups: "Keeping up with enquiries and follow-ups",
            booking_admin: "Managing bookings, appointments or orders",
            repeated_questions: "Answering the same customer questions",
            hard_to_find: "Getting discovered by new customers",
            offer_clarity: "Explaining services, products or pricing clearly",
            trust: "Building confidence before a customer commits",
            repeat_business: "Encouraging customers to return",
            not_sure: "I'm not sure yet"
        },
        priority: {
            visibility: "Help more of the right people find the business",
            enquiries: "Generate more relevant enquiries",
            booking: "Make booking or ordering easier",
            responses: "Handle customer messages more consistently",
            credibility: "Present the business more clearly and professionally",
            retention: "Improve the experience for existing customers",
            exploring: "I'm exploring and want a clearer picture"
        }
    };

    const submittedQuestionLabels = {
        industry: "Business industry",
        discovery: "Where customers currently discover the business",
        contactMethods: "How customers currently contact or buy",
        friction: "Operational challenges selected",
        priority: "Main business priority"
    };

    function readableSubmittedValue(questionId, value) {
        const labels = submittedAnswerLabels[questionId] || {};
        const values = Array.isArray(value) ? value : [value];
        if (!values.length) return "No answer recorded";
        return values.map((entry) => {
            const key = String(entry == null ? "" : entry);
            return labels[key] || key.replace(/_/g, " ");
        }).filter(Boolean).join(", ") || "No answer recorded";
    }

    function renderSubmittedAnswers(parent, item) {
        const section = addSection(
            parent,
            "Submitted answers",
            "Original responses provided by the respondent. These are self-reported and have not been independently verified."
        );
        const responses = Array.isArray(item.responses) ? item.responses : [];
        const knownQuestions = ["industry", "discovery", "contactMethods", "friction", "priority"];
        const responseMap = new Map(responses
            .filter((entry) => entry && typeof entry === "object" && typeof entry.question_id === "string")
            .map((entry) => [entry.question_id, entry.answer]));
        knownQuestions.forEach((questionId) => {
            const row = element("div", "bfa-submitted-answer");
            row.appendChild(element("strong", "", submittedQuestionLabels[questionId]));
            row.appendChild(element("p", "", responseMap.has(questionId)
                ? readableSubmittedValue(questionId, responseMap.get(questionId))
                : "No answer recorded"));
            section.appendChild(row);
        });
        if (!responses.length) {
            section.appendChild(element("p", "bfa-submitted-empty",
                "The assessment record does not contain a structured response list."));
        }
    }

    async function renderPrivacyRequestSection(parent, item) {
        const section = addSection(
            parent,
            "Privacy request register",
            "Record access, correction or deletion requests separately from consent withdrawal. Recording a request does not itself disclose, correct or delete information. Verify identity and authority before processing."
        );
        const requestRows = await api(
            "/rest/v1/business_assessment_privacy_requests?select=id,request_type,request_channel,verification_method,identity_verified,verified_at,status,case_reference,request_summary,recorded_by,assigned_to,received_at,updated_at,completed_at&assessment_id=eq." +
            encodeURIComponent(item.id) + "&order=received_at.desc&limit=50"
        );
        const requests = Array.isArray(requestRows) ? requestRows : [];

        if (!requests.length) {
            section.appendChild(element("p", "bfa-inspection-meta",
                "No privacy requests have been recorded for this assessment."));
        }

        for (const request of requests) {
            const card = element("article", "bfa-inspection-evidence");
            card.appendChild(element("div", "bfa-inspection-evidence-heading",
                request.request_type.charAt(0).toUpperCase() + request.request_type.slice(1) + " request"));
            card.appendChild(element("p", "bfa-inspection-meta",
                "Status: " + request.status.replace(/_/g, " ") +
                " · Received: " + inspectionTimestamp(request.received_at) +
                " · Channel: " + request.request_channel));
            card.appendChild(element("p", "bfa-inspection-meta",
                "Identity and authority: " + (request.identity_verified ? "Verified" : "Not verified")));
            if (request.verified_at) {
                card.appendChild(element("p", "bfa-inspection-meta",
                    "Verified at: " + inspectionTimestamp(request.verified_at) +
                    " · Method: " + String(request.verification_method || "not recorded")));
            }
            if (request.case_reference) {
                card.appendChild(element("p", "bfa-inspection-meta", "Case reference: " + request.case_reference));
            }
            if (request.request_summary) {
                card.appendChild(element("p", "bfa-inspection-excerpt", request.request_summary));
            }
            card.appendChild(element("p", "bfa-inspection-meta",
                "Recorded by administrator ID: " + String(request.recorded_by || "not recorded")));

            const events = await api(
                "/rest/v1/business_assessment_privacy_request_events?select=event_type,previous_status,new_status,reason,performed_by,performed_at&request_id=eq." +
                encodeURIComponent(request.id) + "&order=performed_at.desc&limit=50"
            );
            (Array.isArray(events) ? events : []).forEach((event) => {
                card.appendChild(element("p", "bfa-inspection-meta",
                    event.event_type.replace(/_/g, " ") + " · " +
                    inspectionTimestamp(event.performed_at) + " · Admin ID: " +
                    String(event.performed_by || "not recorded") + " · " + event.reason));
            });

            if (request.status === "verification_pending") {
                const verifyForm = element("form", "bfa-retention-form");
                verifyForm.appendChild(element("strong", "", "Verify identity and authority"));
                appendManualSelect(verifyForm, "Verification method", [
                    ["reply_to_assessment_email", "Reply from assessment email"],
                    ["callback_to_assessment_number", "Callback to assessment number"],
                    ["verified_existing_client_channel", "Existing verified client channel"],
                    ["other", "Other documented method"]
                ], "reply_to_assessment_email");
                const method = verifyForm.querySelector("select");
                const note = element("textarea");
                note.maxLength = 500;
                note.minLength = 20;
                note.required = true;
                note.rows = 2;
                note.placeholder = "Record how identity and authority were confirmed (20–500 characters).";
                verifyForm.appendChild(note);
                const verifyButton = element("button", "bfa-inspection-secondary", "Confirm verification");
                verifyButton.type = "submit";
                verifyForm.appendChild(verifyButton);
                verifyForm.addEventListener("submit", async (event) => {
                    event.preventDefault();
                    if (note.value.trim().length < 20) return;
                    verifyButton.disabled = true;
                    try {
                        await api("/rest/v1/rpc/verify_business_assessment_privacy_request", {
                            method: "POST",
                            body: JSON.stringify({
                                p_request_id: request.id,
                                p_verification_method: method.value,
                                p_reason: note.value.trim()
                            })
                        });
                        await replacePrivacyRequestSection(parent, section, item);
                    } catch (error) {
                        verifyButton.disabled = false;
                        verifyForm.appendChild(element("p", "bfa-inspection-message",
                            error.message || "Verification could not be recorded."));
                    }
                });
                card.appendChild(verifyForm);
            } else if (request.status === "verified" || request.status === "in_progress") {
                const statusForm = element("form", "bfa-retention-form");
                const reason = element("textarea");
                reason.maxLength = 500;
                reason.minLength = 20;
                reason.required = true;
                reason.rows = 2;
                reason.placeholder = "Reason for this status change (20–500 characters).";
                statusForm.appendChild(reason);
                const nextStatus = request.status === "verified" ? "in_progress" : "completed";
                const nextLabel = nextStatus === "in_progress" ? "Start processing" : "Mark completed";
                const updateButton = element("button", "bfa-inspection-secondary", nextLabel);
                updateButton.type = "submit";
                statusForm.appendChild(updateButton);
                const rejectButton = element("button", "bfa-inspection-secondary", "Reject request");
                rejectButton.type = "button";
                statusForm.appendChild(rejectButton);
                const updateStatus = async (statusValue) => {
                    if (reason.value.trim().length < 20) {
                        statusForm.appendChild(element("p", "bfa-inspection-message",
                            "Enter a reason of at least 20 characters."));
                        return;
                    }
                    updateButton.disabled = true;
                    rejectButton.disabled = true;
                    try {
                        await api("/rest/v1/rpc/update_business_assessment_privacy_request_status", {
                            method: "POST",
                            body: JSON.stringify({
                                p_request_id: request.id,
                                p_new_status: statusValue,
                                p_reason: reason.value.trim()
                            })
                        });
                        await replacePrivacyRequestSection(parent, section, item);
                    } catch (error) {
                        updateButton.disabled = false;
                        rejectButton.disabled = false;
                        statusForm.appendChild(element("p", "bfa-inspection-message",
                            error.message || "The request status could not be updated."));
                    }
                };
                statusForm.addEventListener("submit", (event) => {
                    event.preventDefault();
                    updateStatus(nextStatus);
                });
                rejectButton.addEventListener("click", () => updateStatus("rejected"));
                card.appendChild(statusForm);
            } else {
                card.appendChild(element("p", "bfa-inspection-meta",
                    "This request is closed. No further status changes are available."));
            }
            section.appendChild(card);
        }

        const form = element("form", "bfa-manual-evidence-form");
        form.appendChild(element("h4", "", "Record a privacy request"));
        form.appendChild(element("p", "bfa-inspection-meta",
            "Record only a short operational summary and an internal case reference. Do not paste identity documents, full correspondence or unnecessary personal information. No assessment or evidence is automatically deleted."));
        appendManualSelect(form, "Request type", [
            ["access", "Access"],
            ["correction", "Correction"],
            ["deletion", "Deletion"]
        ], "access");
        const type = form.querySelector("select");
        appendManualSelect(form, "Request received through", [
            ["email", "Email"],
            ["whatsapp", "WhatsApp"],
            ["phone", "Phone call"],
            ["in_person", "In person"],
            ["other", "Other"]
        ], "email");
        const channel = form.querySelectorAll("select")[1];
        const caseReference = appendManualInput(form, "Internal case reference (optional)", "text", "", 120);
        const summary = element("textarea");
        summary.maxLength = 1000;
        summary.rows = 3;
        summary.placeholder = "Short summary only. Do not include unnecessary personal data.";
        const summaryLabel = element("label", "bfa-manual-field", "Request summary (optional)");
        summaryLabel.appendChild(summary);
        form.appendChild(summaryLabel);
        const submit = element("button", "bfa-inspection-primary", "Record request");
        submit.type = "submit";
        form.appendChild(submit);
        const message = element("p", "bfa-inspection-message");
        message.setAttribute("role", "status");
        form.appendChild(message);
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            submit.disabled = true;
            try {
                await api("/rest/v1/rpc/record_business_assessment_privacy_request", {
                    method: "POST",
                    body: JSON.stringify({
                        p_assessment_id: item.id,
                        p_request_type: type.value,
                        p_request_channel: channel.value,
                        p_case_reference: caseReference.value.trim() || null,
                        p_request_summary: summary.value.trim() || null
                    })
                });
                await replacePrivacyRequestSection(parent, section, item);
            } catch (error) {
                submit.disabled = false;
                message.textContent = error.message || "The privacy request could not be recorded.";
            }
        });
        section.appendChild(form);
    }

    async function replacePrivacyRequestSection(parent, oldSection, item) {
        const nextSibling = oldSection.nextSibling;
        await renderPrivacyRequestSection(parent, item);
        const replacement = parent.lastElementChild;
        if (!replacement || replacement === oldSection) {
            throw new Error("The privacy request panel could not be refreshed.");
        }
        parent.insertBefore(replacement, nextSibling);
        oldSection.remove();
    }

    async function showAssessment(id) {
        const item = assessments.find((record) => record.id === id);
        if (!item) return;
        selectedId = id;
        renderList();
        detail.hidden = false;
        detailPlaceholder.hidden = true;
        detailContent.hidden = false;
        detailContent.replaceChildren();

        const report = item.report || {};
        const header = element("header", "bfa-detail-header");
        header.appendChild(element("span", "bfa-eyebrow", "ASSESSMENT / " + String(item.assessment_version || "version not recorded")));
        header.appendChild(element("h2", "", report.title || item.business_name || "Business assessment"));
        const tags = element("div", "bfa-detail-tags");
        [
            report.industry && report.industry.label || item.industry,
            "Website: " + (report.website_status || "Not established"),
            report.priority && report.priority.label,
            displayStatus(item.status)
        ].filter(Boolean).forEach((tag) => tags.appendChild(element("span", "bfa-tag", tag)));
        header.appendChild(tags);
        detailContent.appendChild(header);

        const context = addSection(detailContent, "Submitted business context", "Information supplied by the respondent. This has not been independently verified.");
        addList(context, [
            report.business_name ? "Business: " + report.business_name : "",
            report.location ? "Location: " + report.location : "",
            report.industry && report.industry.label ? "Industry: " + report.industry.label : "",
            report.priority && report.priority.label ? "Priority: " + report.priority.label : "",
            Array.isArray(report.discovery_channels) ? "Discovery routes: " + report.discovery_channels.join(", ") : "",
            Array.isArray(report.contact_methods) ? "Customer contact methods: " + report.contact_methods.join(", ") : ""
        ].filter(Boolean));


    function renderInspectionConsentAudit(parent, item) {
        const section = addSection(
            parent,
            "Public-presence consent audit",
            "Inspection permission is separate from the respondent's request to be contacted. This records the permission snapshot supplied with the assessment."
        );
        const presence = item.business_profile && item.business_profile.public_presence &&
            typeof item.business_profile.public_presence === "object"
            ? item.business_profile.public_presence
            : {};
        const consented = presence.inspection_consent === true;
        const currentVersion = "bof-public-presence-manual-v2";
        const version = typeof presence.inspection_consent_version === "string" &&
            presence.inspection_consent_version.trim()
            ? presence.inspection_consent_version
            : "Not recorded";
        const timestamp = presence.consented_at
            ? inspectionTimestamp(presence.consented_at)
            : "Not recorded";
        const versionIsCurrent = version === currentVersion;
        const status = consented && versionIsCurrent
            ? "Granted for the current manual-review consent version"
            : consented
                ? "Consent flag is true, but the recorded version is not the current manual-review version"
                : "No current manual-review consent recorded";
        [
            ["Inspection consent", consented ? "Yes" : "No"],
            ["Consent status", status],
            ["Consent version", version],
            ["Consent recorded at", timestamp]
        ].forEach(([label, value]) => {
            const row = element("div", "bfa-submitted-answer");
            row.appendChild(element("strong", "", label));
            row.appendChild(element("p", "", value));
            section.appendChild(row);
        });
    }

        renderSubmittedAnswers(detailContent, item);
        renderInspectionConsentAudit(detailContent, item);

        const strengths = addSection(detailContent, "Current starting point");
        addList(strengths, report.current_starting_point);

        const findingsSection = addSection(detailContent, "Opportunities and evidence");
        if (Array.isArray(report.findings) && report.findings.length) {
            report.findings.forEach((finding) => {
                const box = element("article", "bfa-finding");
                const title = element("div", "bfa-finding-title");
                title.appendChild(element("strong", "", finding.title || "Opportunity"));
                title.appendChild(element("span", "bfa-evidence",
                    finding.evidence_classification === "self_reported" ? "SELF-REPORTED" :
                    String(finding.evidence_classification || "UNVERIFIED").replace(/_/g, " ").toUpperCase()));
                box.appendChild(title);
                if (finding.explanation) box.appendChild(element("p", "", finding.explanation));
                if (finding.confidence_basis) {
                    const basis = element("p");
                    basis.append(element("strong", "", "Confidence basis: "), document.createTextNode(finding.confidence_basis));
                    box.appendChild(basis);
                }
                if (finding.business_implication) {
                    const implication = element("p");
                    implication.append(element("strong", "", "Business implication: "), document.createTextNode(finding.business_implication));
                    box.appendChild(implication);
                }
                if (finding.next_action) {
                    const action = element("p");
                    action.append(element("strong", "", "Suggested next action: "), document.createTextNode(finding.next_action));
                    box.appendChild(action);
                }
                findingsSection.appendChild(box);
            });
        } else {
            findingsSection.appendChild(element("p", "", "No separate opportunity finding was recorded."));
        }

        const recommendations = addSection(detailContent, "Recommended next steps");
        if (Array.isArray(report.recommendations) && report.recommendations.length) {
            report.recommendations.forEach((recommendation) => {
                const p = element("p");
                p.appendChild(element("strong", "", recommendation.title || recommendation.service_id || "Suggested service"));
                p.appendChild(document.createTextNode(" " + (recommendation.recommended_action || recommendation.description || "")));
                recommendations.appendChild(p);
            });
        } else {
            recommendations.appendChild(element("p", "", "No specific Swayphics service was recommended from these answers."));
        }

        try {
            const enquiry = await loadLinkedEnquiry(id);
            if (enquiry) {
                renderContactCard(detailContent, enquiry);
            } else if (item.contact_requested) {
                detailContent.appendChild(element("p", "bfa-readonly-note",
                    "A contact request is recorded, but the linked enquiry could not be retrieved."));
            } else {
                detailContent.appendChild(element("p", "bfa-readonly-note",
                    "The respondent did not request contact. This is an assessment record only, not a sales lead."));
            }
        } catch (error) {
            detailContent.appendChild(element("p", "bfa-readonly-note",
                "The assessment is available, but its linked enquiry details could not be loaded."));
        }

        const disclaimer = addSection(detailContent, "Evidence note");
        disclaimer.appendChild(element("p", "", report.disclaimer ||
            "This assessment is based on respondent answers. No independent website, social-media or Google Business Profile inspection has been performed."));

        try {
            await renderPrivacyRequestSection(detailContent, item);
        } catch (error) {
            const privacyError = addSection(detailContent, "Privacy request register");
            privacyError.appendChild(element("p", "bfa-inspection-notice",
                "Privacy request records could not be loaded. " + (error.message || "Refresh the assessment to try again.")));
        }

        try {
            await renderManualEvidenceSection(detailContent, item);
        } catch (error) {
            const inspectionError = addSection(detailContent, "Independent public-presence inspection");
            inspectionError.appendChild(element("p", "bfa-inspection-notice",
                "Inspection history could not be loaded. " + (error.message || "Refresh the assessment to try again.")));
        }
        renderConversionSection(detailContent, item, report);

        const actions = element("div", "bfa-detail-actions");
        const copyButton = element("button", "", "Copy report");
        copyButton.type = "button";
        copyButton.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(reportToText(report));
                copyButton.textContent = "Copied";
                window.setTimeout(() => { copyButton.textContent = "Copy report"; }, 1800);
            } catch (error) {
                copyButton.textContent = "Copy unavailable";
            }
        });
        actions.appendChild(copyButton);
        const workspaceLink = element("a", "", "Return to admin dashboard");
        workspaceLink.href = "../admin/index.html";
        actions.appendChild(workspaceLink);
        detailContent.appendChild(actions);
    }

    function reportToText(report) {
        const lines = [
            "SWAYPHICS BUSINESS OPPORTUNITY FINDER",
            report.title || "",
            report.industry && report.industry.label ? "Industry: " + report.industry.label : "",
            report.location ? "Location: " + report.location : "",
            "Website status: " + (report.website_status || "Not established from your answers"),
            "",
            "CURRENT STARTING POINT",
            ...(Array.isArray(report.current_starting_point) ? report.current_starting_point.map((item) => "- " + item) : []),
            "",
            "OPPORTUNITIES"
        ];
        (Array.isArray(report.findings) ? report.findings : []).forEach((item) => {
            lines.push("- " + item.title + " [" + (item.evidence_classification || "unverified") + "]: " + (item.explanation || ""));
            if (item.next_action) lines.push("  Next action: " + item.next_action);
        });
        lines.push("", report.disclaimer || "");
        return lines.filter(Boolean).join("\n");
    }

    async function loadAssessments() {
        setStatus("Loading private assessment records…");
        const columns = [
            "id", "assessment_version", "status", "business_name", "industry",
            "business_profile", "responses", "findings", "report", "contact_requested",
            "contact_requested_at", "lead_id", "submitted_at", "created_at", "updated_at"
        ].join(",");
        const rows = await api("/rest/v1/business_assessments?select=" + columns + "&order=submitted_at.desc&limit=200");
        assessments = Array.isArray(rows) ? rows : [];
        renderList();
        setStatus(assessments.length
            ? assessments.length + " assessment record" + (assessments.length === 1 ? "" : "s") + " loaded."
            : "No submitted assessments have been recorded yet.");
        app.hidden = false;

        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get("assessment");
        if (requestedId && assessments.some((item) => item.id === requestedId)) {
            await showAssessment(requestedId);
        } else {
            detail.hidden = false;
            detailPlaceholder.hidden = false;
            detailContent.hidden = true;
        }
    }

    async function verifyAdminAccess() {
        if (!localStorage.getItem(ACCESS_KEY)) {
            window.location.href = "../admin/index.html";
            return false;
        }

        await refreshAdminSession(false);
        let userResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
            method: "GET",
            headers: {
                "apikey": SUPABASE_PUBLISHABLE_KEY,
                "Authorization": "Bearer " + (accessToken || "")
            }
        });

        if (userResponse.status === 401 && await refreshAdminSession(true)) {
            userResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
                method: "GET",
                headers: {
                    "apikey": SUPABASE_PUBLISHABLE_KEY,
                    "Authorization": "Bearer " + accessToken
                }
            });
        }
        if (!userResponse.ok) {
            localStorage.removeItem(ACCESS_KEY);
            localStorage.removeItem(REFRESH_KEY);
            window.location.href = "../admin/index.html";
            return false;
        }

        const user = await userResponse.json();
        if (!user || typeof user.id !== "string" || !user.id) {
            throw new Error("Your administrator identity could not be verified.");
        }

        const isAdmin = await api("/rest/v1/rpc/is_swayphics_admin", {
            method: "POST",
            body: "{}"
        });
        if (isAdmin !== true) {
            throw new Error("This account does not have Swayphics administrator access.");
        }
        return true;
    }

    document.querySelectorAll("[data-bfa-filter]").forEach((button) => {
        button.addEventListener("click", () => {
            currentFilter = button.dataset.bfaFilter || "all";
            document.querySelectorAll("[data-bfa-filter]").forEach((item) => {
                item.setAttribute("aria-pressed", String(item === button));
            });
            renderList();
        });
    });

    search.addEventListener("input", renderList);
    refreshButton.addEventListener("click", () => {
        refreshButton.disabled = true;
        loadAssessments().catch((error) => setStatus(error.message, "error"))
            .finally(() => { refreshButton.disabled = false; });
    });

    (async () => {
        try {
            const authorised = await verifyAdminAccess();
            if (!authorised) return;
            await loadAssessments();
        } catch (error) {
            app.hidden = true;
            setStatus(error.message || "The assessment records could not be loaded.", "error");
        }
    })();
})();
