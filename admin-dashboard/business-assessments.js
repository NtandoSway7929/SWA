/* Swayphics Internal BOF Research Workbench
   Connects to Swayphics Supabase (sqifhribgsqfaxgtobsa) using the authenticated
   administrator session. All untrusted text is rendered via textContent / DOM nodes. */

(function () {
    "use strict";

    const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
    const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";

    const CATEGORY_LABELS = {
        customer_acquisition: "Customer acquisition",
        conversion_architecture: "Conversion architecture",
        operations_and_response: "Operations and response",
        brand_and_credibility: "Brand and credibility",
        retention_and_reputation: "Retention and reputation",
        competitive_advantage: "Competitive advantage"
    };

    const CLASSIFICATION_LABELS = {
        observed: "Observed",
        self_reported: "Self-reported",
        inferred: "Inferred",
        not_checked: "Not checked",
        blocked: "Blocked",
        ambiguous: "Ambiguous"
    };

    const SWAYPHICS_CATALOGUE = {
        starter_package: { title: "Starter Package", investment: "R3,499", href: "/#services" },
        launch_package: { title: "Launch Package", investment: "R9,499", href: "/#services" },
        growth_package: { title: "Growth Package", investment: "R15,499", href: "/#services" },
        website: { title: "Website Design & Development", investment: "From R4,500 (or Launch R9,499)", href: "/services/website-design/" },
        google: { title: "Google Business Profile Setup", investment: "R850", href: "/services/google-business-profile/" },
        booking: { title: "Booking / Appointment Systems", investment: "R1,500 to R3,000", href: "/services/booking-systems/" },
        replies: { title: "AI Customer Reply Setup", investment: "R2,500 to R4,500", href: "/services/ai-customer-replies/" },
        reviews: { title: "Review Collection System", investment: "R850 to R1,500", href: "/services/review-collection/" },
        brand_identity: { title: "Brand Identity Design", investment: "From R2,200 (or Starter R3,499)", href: "/services/brand-identity/" },
        professional_email: { title: "Professional Email Setup", investment: "R450 to R850", href: "/services/professional-email-setup/" },
        digital_card: { title: "Digital Business Card / Link-in-Bio", investment: "R450 to R850", href: "/services/digital-business-card/" },
        company_registration: { title: "Company Registration Assistance", investment: "R650 service fee (CIPC fees separate)", href: "/services/company-registration/" },
        website_maintenance: { title: "Website Maintenance & Care", investment: "R650 to R1,000 / month", href: "/services/website-maintenance/" }
    };

    const state = {
        accessToken: "",
        adminUserId: "",
        assessments: [],
        enquiriesByAssessment: new Map(),
        evidenceByAssessment: new Map(),
        leads: [],
        selectedId: null,
        filter: "all",
        search: "",
        manualEvidenceTableAvailable: true
    };

    const els = {
        status: document.getElementById("bof-status"),
        app: document.getElementById("bof-app"),
        openNewBtn: document.getElementById("bof-open-new-research"),
        closeNewBtn: document.getElementById("bof-close-new-research"),
        newPanel: document.getElementById("bof-new-research-panel"),
        newForm: document.getElementById("bof-new-research-form"),
        newStatus: document.getElementById("bof-new-research-status"),
        refreshBtn: document.getElementById("bof-refresh"),
        searchInput: document.getElementById("bof-search"),
        filterButtons: Array.from(document.querySelectorAll("[data-bof-filter]")),
        count: document.getElementById("bof-count"),
        list: document.getElementById("bof-record-list"),
        placeholder: document.getElementById("bof-detail-placeholder"),
        detailContent: document.getElementById("bof-detail-content")
    };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function setStatus(message, tone) {
        if (!els.status) return;
        els.status.textContent = message;
        els.status.className = "bof-wb-status" + (tone ? " is-" + tone : "");
    }

    function validatePublicHttpUrl(raw) {
        const value = String(raw || "").trim();
        if (!value) return "";
        let parsed;
        try {
            parsed = new URL(value);
        } catch {
            return null;
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        if (parsed.username || parsed.password) return null;
        const host = parsed.hostname.toLowerCase();
        if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost") ||
            /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":") || !host.includes(".")) {
            return null;
        }
        parsed.hash = "";
        return parsed.toString();
    }

    function formatDate(iso) {
        if (!iso) return "Not recorded";
        try {
            return new Intl.DateTimeFormat("en-ZA", {
                dateStyle: "medium",
                timeStyle: "short"
            }).format(new Date(iso));
        } catch {
            return String(iso);
        }
    }

    async function apiFetch(path, options) {
        const opts = options || {};
        const headers = Object.assign({
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: "Bearer " + state.accessToken,
            "Content-Type": "application/json"
        }, opts.headers || {});
        const response = await fetch(SUPABASE_URL + path, Object.assign({}, opts, { headers }));
        const text = await response.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = text;
        }
        if (!response.ok) {
            const err = new Error((data && (data.message || data.error || data.hint)) || ("Request failed (" + response.status + ")"));
            err.status = response.status;
            err.data = data;
            throw err;
        }
        return data;
    }

    async function verifyAdminSession() {
        const storedToken = localStorage.getItem("swayphics_admin_access_token") || "";
        if (!storedToken) {
            setStatus("Administrator sign-in is required. Sign in through the Swayphics Admin portal first.", "error");
            return false;
        }
        state.accessToken = storedToken;
        try {
            const userResp = await fetch(SUPABASE_URL + "/auth/v1/user", {
                headers: {
                    apikey: SUPABASE_PUBLISHABLE_KEY,
                    Authorization: "Bearer " + state.accessToken
                }
            });
            if (!userResp.ok) {
                setStatus("Your administrator session has expired. Return to the Admin Dashboard to sign in again.", "error");
                return false;
            }
            const user = await userResp.json();
            state.adminUserId = user.id || "";
            const isAdmin = await apiFetch("/rest/v1/rpc/is_swayphics_admin", { method: "POST", body: "{}" });
            if (isAdmin !== true) {
                setStatus("This account does not have active Swayphics administrator permissions.", "error");
                return false;
            }
            return true;
        } catch {
            setStatus("Unable to verify administrator session right now. Please refresh or sign in again.", "error");
            return false;
        }
    }

    async function loadWorkbenchData() {
        setStatus("Loading business dossiers and CRM records...");
        try {
            const [assessments, enquiries, leads] = await Promise.all([
                apiFetch("/rest/v1/business_assessments?select=*&order=submitted_at.desc&limit=200"),
                apiFetch("/rest/v1/website_enquiries?select=id,name,business_name,email,phone,message,status,assessment_id,converted_lead_id,created_at&assessment_id=not.is.null&limit=200"),
                apiFetch("/rest/v1/leads?select=id,contact_name,business_name,email,phone,source,status&order=created_at.desc&limit=300")
            ]);

            state.assessments = Array.isArray(assessments) ? assessments : [];
            state.leads = Array.isArray(leads) ? leads : [];
            state.enquiriesByAssessment.clear();
            (Array.isArray(enquiries) ? enquiries : []).forEach((enq) => {
                if (enq.assessment_id) state.enquiriesByAssessment.set(enq.assessment_id, enq);
            });

            // Load append-only manual evidence if forward migration is active
            state.evidenceByAssessment.clear();
            try {
                const evidenceRows = await apiFetch("/rest/v1/business_assessment_manual_evidence?select=*&order=created_at.desc&limit=500");
                state.manualEvidenceTableAvailable = true;
                (Array.isArray(evidenceRows) ? evidenceRows : []).forEach((row) => {
                    const list = state.evidenceByAssessment.get(row.assessment_id) || [];
                    list.push(row);
                    state.evidenceByAssessment.set(row.assessment_id, list);
                });
            } catch {
                state.manualEvidenceTableAvailable = false;
            }

            setStatus("Connected to Swayphics Business Opportunity Finder. " + state.assessments.length + " dossier(s) loaded.", "ok");
            if (els.app) els.app.hidden = false;
            if (els.openNewBtn) els.openNewBtn.hidden = false;
            renderList();
            if (state.selectedId) {
                const stillPresent = state.assessments.find((a) => a.id === state.selectedId);
                if (stillPresent) renderDetail(stillPresent);
            }
        } catch (err) {
            setStatus("Failed to load BOF dossiers: " + err.message, "error");
        }
    }

    function getFilteredAssessments() {
        const term = state.search.trim().toLowerCase();
        return state.assessments.filter((item) => {
            const origin = item.discovery_origin || "public_diagnostic";
            const qual = item.qualification_status || "unreviewed";
            if (state.filter === "internal_research" && origin !== "internal_research") return false;
            if (state.filter === "public_diagnostic" && origin !== "public_diagnostic") return false;
            if (state.filter === "contact_requested" && !item.contact_requested) return false;
            if (state.filter === "qualified_for_outreach" && qual !== "qualified_for_outreach") return false;
            if (state.filter === "converted" && item.status !== "converted" && !item.lead_id) return false;
            if (!term) return true;
            const hay = [
                item.business_name,
                item.industry,
                item.id,
                item.business_profile && item.business_profile.location
            ].filter(Boolean).join(" ").toLowerCase();
            return hay.includes(term);
        });
    }

    function renderList() {
        if (!els.list) return;
        const rows = getFilteredAssessments();
        if (els.count) els.count.textContent = rows.length + (rows.length === 1 ? " dossier" : " dossiers");
        els.list.replaceChildren();
        if (rows.length === 0) {
            els.list.append(el("p", "bof-wb-empty", "No dossiers match the current filter."));
            return;
        }
        rows.forEach((item) => {
            const btn = el("button", "bof-wb-record-item" + (item.id === state.selectedId ? " is-selected" : ""));
            btn.type = "button";
            btn.append(el("span", "bof-wb-record-title", item.business_name || "Unnamed business"));
            const meta = el("span", "bof-wb-record-meta");
            const originLabel = (item.discovery_origin === "internal_research") ? "Internal" : "Public";
            meta.append(el("span", "", originLabel));
            meta.append(el("span", "", item.industry || "General"));
            meta.append(el("span", "", item.lead_id ? "Converted" : (item.contact_requested ? "Contact requested" : (item.qualification_status || item.status))));
            btn.append(meta);
            btn.addEventListener("click", () => {
                state.selectedId = item.id;
                renderList();
                renderDetail(item);
            });
            els.list.append(btn);
        });
    }

    function buildDeterministicInternalBaseline(input) {
        const findings = [];
        const strengths = [];
        const serviceKeys = new Set();
        const hasWebsite = Boolean(input.website_url);
        const hasGbp = Boolean(input.google_business_url);
        const hasSocial = Boolean(input.social_url);

        if (hasWebsite) {
            strengths.push({
                id: "int-str-website",
                category: "competitive_advantage",
                title: "Existing website URL recorded for direct inspection",
                evidence_classification: "not_checked",
                source_ref: input.website_url,
                confidence: "Exploratory",
                confidence_basis: "URL recorded at intake; verify layout, mobile speed and conversion paths in the Evidence Ledger.",
                detail: "Confirm what already works before proposing redesign scope."
            });
        } else {
            findings.push({
                id: "int-opp-no-website",
                category: "conversion_architecture",
                title: "Verify whether an owned website destination is missing",
                evidence_classification: "not_checked",
                source_ref: "internal_intake",
                confidence: "Exploratory",
                confidence_basis: "No website URL supplied at intake; confirm before attributing a gap.",
                implication: "If the business has no dedicated web destination, prospective buyers have no central hub for services, proof and enquiries.",
                recommended_action: "Verify public web presence; if absent, evaluate Launch Package (R9,499) or Website Design.",
                service_key: "launch_package"
            });
            serviceKeys.add("launch_package");
            serviceKeys.add("website");
        }

        if (!hasGbp) {
            findings.push({
                id: "int-opp-gbp",
                category: "customer_acquisition",
                title: "Verify Google Business Profile visibility and local completeness",
                evidence_classification: "not_checked",
                source_ref: "internal_intake",
                confidence: "Exploratory",
                confidence_basis: "No Google Business Profile URL supplied at intake.",
                implication: "Unclaimed or incomplete local profiles reduce local map discovery and call/direction actions.",
                recommended_action: "Check Google Maps for the trading name and locality; record observed listing status in the Evidence Ledger.",
                service_key: "google"
            });
            serviceKeys.add("google");
        }

        if (input.business_model === "local_appointment") {
            findings.push({
                id: "int-opp-booking",
                category: "operations_and_response",
                title: "Evaluate appointment booking and enquiry response friction",
                evidence_classification: "inferred",
                source_ref: "business_model:local_appointment",
                confidence: "Exploratory",
                confidence_basis: "Inferred from appointment-based business model pending direct verification.",
                implication: "Appointment businesses often lose bookings when customers must wait for manual calendar replies.",
                recommended_action: "Check whether online booking or structured WhatsApp enquiry routing is visible on public channels.",
                service_key: "booking"
            });
            serviceKeys.add("booking");
            serviceKeys.add("replies");
        }

        if (hasSocial) {
            strengths.push({
                id: "int-str-social",
                category: "competitive_advantage",
                title: "Public social profile supplied for verification",
                evidence_classification: "not_checked",
                source_ref: input.social_url,
                confidence: "Exploratory",
                confidence_basis: "Public social URL supplied at intake; inspect bio, offer clarity and contact link.",
                detail: "Social profiles frequently show active demand even when web infrastructure lags behind."
            });
        }

        serviceKeys.add("brand_identity");
        serviceKeys.add("reviews");

        const recommendedServices = [...serviceKeys]
            .filter((k) => Object.hasOwn(SWAYPHICS_CATALOGUE, k))
            .map((k) => Object.assign({ key: k }, SWAYPHICS_CATALOGUE[k]));

        return {
            findings,
            report: {
                report_version: "bof-internal-dossier-v2",
                generated_at: new Date().toISOString(),
                business_name: input.business_name,
                industry_label: input.industry,
                location: input.location,
                strengths,
                opportunities: findings,
                recommended_services: recommendedServices,
                limitations: [
                    "Internal intake baseline only. Record verified observations in the Evidence Ledger before client outreach or proposal drafting."
                ]
            }
        };
    }

    function findPossibleDuplicateLeads(item) {
        const enquiry = state.enquiriesByAssessment.get(item.id);
        const targetName = (item.business_name || "").trim().toLowerCase();
        const targetEmail = (enquiry && enquiry.email ? enquiry.email : "").trim().toLowerCase();
        const targetPhone = (enquiry && enquiry.phone ? enquiry.phone : "").replace(/\D+/g, "");
        return state.leads.filter((lead) => {
            if (targetEmail && lead.email && lead.email.trim().toLowerCase() === targetEmail) return true;
            if (targetPhone && lead.phone && lead.phone.replace(/\D+/g, "") === targetPhone) return true;
            if (targetName && lead.business_name && lead.business_name.trim().toLowerCase() === targetName) return true;
            return false;
        });
    }

    function buildClientSafeSummaryText(item, evidenceList) {
        const report = item.report || {};
        const lines = [
            "SWAYPHICS BUSINESS OPPORTUNITY DOSSIER",
            "Business: " + (item.business_name || "Unnamed business"),
            "Industry: " + (report.industry_label || item.industry || "General"),
            "Location: " + ((item.business_profile && item.business_profile.location) || report.location || "Not specified"),
            "Reference: " + item.id,
            ""
        ];
        const strengths = Array.isArray(report.strengths) ? report.strengths : [];
        if (strengths.length) {
            lines.push("VERIFIED STRENGTHS & ADVANTAGES:");
            strengths.forEach((s) => lines.push("- " + s.title + " (" + (CLASSIFICATION_LABELS[s.evidence_classification] || s.evidence_classification) + ")"));
            lines.push("");
        }
        const opportunities = Array.isArray(report.opportunities) ? report.opportunities : (Array.isArray(item.findings) ? item.findings : []);
        if (opportunities.length) {
            lines.push("IDENTIFIED OPPORTUNITIES:");
            opportunities.forEach((o) => {
                lines.push("- " + o.title + " [" + (CATEGORY_LABELS[o.category] || o.category || "Opportunity") + " | Confidence: " + (o.confidence || "Medium") + "]");
                if (o.recommended_action) lines.push("  Next step: " + o.recommended_action);
            });
            lines.push("");
        }
        if (evidenceList.length) {
            lines.push("RECORDED EVIDENCE (" + evidenceList.length + "):");
            evidenceList.forEach((ev) => {
                lines.push("- [" + (CLASSIFICATION_LABELS[ev.evidence_classification] || ev.evidence_classification) + "] " + ev.observation + (ev.source_url ? " (" + ev.source_url + ")" : ""));
            });
            lines.push("");
        }
        const services = Array.isArray(report.recommended_services) ? report.recommended_services : [];
        if (services.length) {
            lines.push("RELEVANT SWAYPHICS SERVICES (LIVE INVESTMENT GUIDE):");
            services.forEach((svc) => lines.push("- " + svc.title + (svc.investment ? " | Investment: " + svc.investment : "")));
        }
        return lines.join("\n");
    }

    function renderDetail(item) {
        if (!els.detailContent || !els.placeholder) return;
        els.placeholder.hidden = true;
        els.detailContent.hidden = false;
        els.detailContent.replaceChildren();

        const report = item.report || {};
        const enquiry = state.enquiriesByAssessment.get(item.id) || null;
        const evidenceList = state.evidenceByAssessment.get(item.id) || [];

        // Header
        const head = el("div", "bof-dossier-head");
        const titleWrap = el("div");
        titleWrap.append(el("h2", "", item.business_name || "Unnamed business"));
        const subText = [
            item.discovery_origin === "internal_research" ? "Internal proactive discovery" : "Public guided diagnostic",
            report.industry_label || item.industry || "General",
            (item.business_profile && item.business_profile.location) || ""
        ].filter(Boolean).join(" · ");
        titleWrap.append(el("p", "bof-dossier-sub", subText));
        head.append(titleWrap);

        const actions = el("div", "bof-dossier-actions");
        const copyBtn = el("button", "bof-wb-secondary-btn", "Copy summary");
        copyBtn.type = "button";
        copyBtn.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(buildClientSafeSummaryText(item, evidenceList));
                copyBtn.textContent = "Summary copied";
                setTimeout(() => { copyBtn.textContent = "Copy summary"; }, 2200);
            } catch {
                copyBtn.textContent = "Copy failed";
            }
        });
        const printBtn = el("button", "bof-wb-secondary-btn", "Print / Save PDF");
        printBtn.type = "button";
        printBtn.addEventListener("click", () => window.print());

        const proposalBtn = el("button", "bof-wb-primary-btn", "Draft proposal from BOF");
        proposalBtn.type = "button";
        proposalBtn.addEventListener("click", () => {
            const snapshot = {
                assessment_id: item.id,
                assessment_version: item.assessment_version,
                business_name: item.business_name || "",
                lead_id: item.lead_id || null,
                captured_at: new Date().toISOString(),
                strengths: Array.isArray(report.strengths) ? report.strengths : [],
                opportunities: Array.isArray(report.opportunities) ? report.opportunities : (Array.isArray(item.findings) ? item.findings : []),
                observed_evidence: evidenceList.filter((ev) => ev.evidence_classification === "observed").map((ev) => ({
                    id: ev.id,
                    source_category: ev.source_category,
                    source_url: ev.source_url,
                    observation: ev.observation,
                    observed_at: ev.observed_at
                })),
                recommended_services: Array.isArray(report.recommended_services) ? report.recommended_services : []
            };
            try {
                sessionStorage.setItem("swayphics_bof_proposal_snapshot", JSON.stringify(snapshot));
            } catch {
                // Continue with hash parameter even if storage is unavailable.
            }
            window.location.href = "index.html#proposal-from-bof=" + encodeURIComponent(item.id);
        });

        actions.append(copyBtn, printBtn, proposalBtn);
        head.append(actions);
        els.detailContent.append(head);

        // Metadata strip
        const strip = el("div", "bof-meta-strip");
        const metaPairs = [
            ["Reference", item.id],
            ["Recorded", formatDate(item.submitted_at || item.created_at)],
            ["Qualification", item.lead_id ? "Converted to CRM Lead" : (item.qualification_status || item.status)],
            ["Evidence coverage", evidenceList.filter((e) => e.evidence_classification === "observed").length + " observed · " + evidenceList.length + " total notes"]
        ];
        metaPairs.forEach(([k, v]) => {
            const cell = el("div", "bof-meta-cell");
            cell.append(el("small", "", k), el("strong", "", v));
            strip.append(cell);
        });
        els.detailContent.append(strip);

        // Public URLs (if present)
        const urls = item.public_presence_urls || {};
        const urlEntries = [
            ["Website", urls.website_url],
            ["Google Business Profile", urls.google_business_url],
            ["Public social profile", urls.social_url],
            ["Other public source", urls.other_source_url]
        ].filter(([, val]) => Boolean(validatePublicHttpUrl(val)));
        if (urlEntries.length) {
            const urlSection = el("section", "bof-section");
            urlSection.append(el("h3", "", "Supplied public sources (open in isolated browser profile)"));
            const ul = el("div", "bof-finding-list");
            urlEntries.forEach(([label, rawUrl]) => {
                const safeUrl = validatePublicHttpUrl(rawUrl);
                if (!safeUrl) return;
                const row = el("div", "bof-finding-row");
                row.append(el("strong", "", label + ": "));
                const link = el("a", "", safeUrl);
                link.href = safeUrl;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                row.append(link);
                ul.append(row);
            });
            urlSection.append(ul);
            els.detailContent.append(urlSection);
        }

        // Verified Strengths
        const strengths = Array.isArray(report.strengths) ? report.strengths : [];
        if (strengths.length) {
            const sec = el("section", "bof-section");
            sec.append(el("h3", "", "Verified strengths and competitive advantages"));
            const list = el("div", "bof-finding-list");
            strengths.forEach((s) => {
                const row = el("div", "bof-finding-row");
                const top = el("div", "bof-finding-top");
                top.append(el("strong", "", s.title || "Strength"));
                const tags = el("div", "bof-tag-row");
                tags.append(el("span", "bof-tag", CLASSIFICATION_LABELS[s.evidence_classification] || "Self-reported"));
                tags.append(el("span", "bof-tag", "Confidence: " + (s.confidence || "Medium")));
                top.append(tags);
                row.append(top);
                if (s.detail) row.append(el("p", "", s.detail));
                if (s.confidence_basis) row.append(el("p", "bof-muted", "Basis: " + s.confidence_basis));
                list.append(row);
            });
            sec.append(list);
            els.detailContent.append(sec);
        }

        // Six-Category Opportunities
        const opps = Array.isArray(report.opportunities) ? report.opportunities : (Array.isArray(item.findings) ? item.findings : []);
        const oppSec = el("section", "bof-section");
        oppSec.append(el("h3", "", "Commercial opportunities and operational gaps"));
        const oppList = el("div", "bof-finding-list");
        if (opps.length === 0) {
            oppList.append(el("p", "bof-wb-empty", "No opportunities recorded yet."));
        } else {
            opps.forEach((f) => {
                const row = el("div", "bof-finding-row");
                const top = el("div", "bof-finding-top");
                top.append(el("strong", "", f.title || "Opportunity"));
                const tags = el("div", "bof-tag-row");
                tags.append(el("span", "bof-tag", CATEGORY_LABELS[f.category] || f.category || "Opportunity"));
                const cls = f.evidence_classification || "self_reported";
                tags.append(el("span", "bof-tag bof-tag--" + cls, CLASSIFICATION_LABELS[cls] || cls));
                tags.append(el("span", "bof-tag", "Confidence: " + (f.confidence || "Medium")));
                top.append(tags);
                row.append(top);
                if (f.implication) row.append(el("p", "", f.implication));
                if (f.recommended_action) row.append(el("p", "", "Recommended action: " + f.recommended_action));
                if (f.confidence_basis) row.append(el("p", "bof-muted", "Evidence basis: " + f.confidence_basis + (f.source_ref ? " (" + f.source_ref + ")" : "")));
                oppList.append(row);
            });
        }
        oppSec.append(oppList);
        els.detailContent.append(oppSec);

        // Recommended Swayphics Services & Investment
        const services = Array.isArray(report.recommended_services) ? report.recommended_services : [];
        if (services.length) {
            const svcSec = el("section", "bof-section");
            svcSec.append(el("h3", "", "Relevant Swayphics services (live Investment catalogue)"));
            const table = el("table", "bof-service-table");
            const thead = el("thead");
            const trHead = el("tr");
            ["Service / Package", "Investment", "Commercial rationale"].forEach((h) => trHead.append(el("th", "", h)));
            thead.append(trHead);
            table.append(thead);
            const tbody = el("tbody");
            services.forEach((svc) => {
                const tr = el("tr");
                tr.append(el("td", "", svc.title || ""));
                tr.append(el("td", "", svc.investment || "Per written quotation"));
                tr.append(el("td", "", svc.description || "Aligned to identified evidence findings."));
                tbody.append(tr);
            });
            table.append(tbody);
            svcSec.append(table);
            els.detailContent.append(svcSec);
        }

        // Append-only Evidence Ledger
        const evSec = el("section", "bof-section");
        evSec.append(el("h3", "", "Append-only evidence ledger"));
        const evListWrap = el("div", "bof-finding-list");
        if (evidenceList.length === 0) {
            evListWrap.append(el("p", "bof-muted", "No manual evidence notes recorded yet for this dossier."));
        } else {
            evidenceList.forEach((ev) => {
                const row = el("div", "bof-finding-row");
                const top = el("div", "bof-finding-top");
                top.append(el("strong", "", ev.observation));
                const tags = el("div", "bof-tag-row");
                tags.append(el("span", "bof-tag bof-tag--" + ev.evidence_classification, CLASSIFICATION_LABELS[ev.evidence_classification] || ev.evidence_classification));
                tags.append(el("span", "bof-tag", ev.source_category));
                tags.append(el("span", "bof-tag", "Identity: " + (ev.identity_match_status || "not_checked")));
                top.append(tags);
                row.append(top);
                if (ev.supporting_excerpt) row.append(el("p", "", "Excerpt: \"" + ev.supporting_excerpt + "\""));
                const safeSrc = validatePublicHttpUrl(ev.source_url);
                if (safeSrc) {
                    const pLink = el("p", "bof-muted", "Source: ");
                    const a = el("a", "", safeSrc);
                    a.href = safeSrc;
                    a.target = "_blank";
                    a.rel = "noopener noreferrer";
                    pLink.append(a);
                    row.append(pLink);
                }
                row.append(el("p", "bof-muted", "Confidence basis: " + ev.confidence_basis + " · Observed: " + formatDate(ev.observed_at)));
                evListWrap.append(row);
            });
        }
        evSec.append(evListWrap);

        // Add Evidence form
        const evFormWrap = el("div", "bof-evidence-form-wrap");
        evFormWrap.style.marginTop = "16px";
        if (!state.manualEvidenceTableAvailable) {
            evFormWrap.append(el("p", "bof-muted", "Append-only evidence storage activates automatically once migration 20270102090000_bof_production_foundation_and_intelligence.sql is applied to production Supabase."));
        } else {
            const form = el("form", "bof-wb-form-grid");
            form.innerHTML = "";
            const fCat = el("div", "bof-wb-field");
            const selCat = el("select");
            [
                ["website", "Business website"],
                ["google_business_profile", "Google Business Profile"],
                ["social_profile", "Public social profile"],
                ["directory_or_tender", "Directory or tender listing"],
                ["other_public_source", "Other public source"]
            ].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; selCat.append(o); });
            fCat.append(el("label", "", "Source category"), selCat);

            const fCls = el("div", "bof-wb-field");
            const selCls = el("select");
            [
                ["observed", "Observed (directly verified on public source)"],
                ["self_reported", "Self-reported (stated by business)"],
                ["inferred", "Inferred (reasoned from observed facts)"],
                ["not_checked", "Not checked"],
                ["blocked", "Blocked / inaccessible"],
                ["ambiguous", "Ambiguous identity match"]
            ].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; selCls.append(o); });
            fCls.append(el("label", "", "Evidence classification"), selCls);

            const fUrl = el("div", "bof-wb-field");
            const inpUrl = el("input");
            inpUrl.type = "url";
            inpUrl.maxLength = 2048;
            inpUrl.placeholder = "https://example.co.za/...";
            fUrl.append(el("label", "", "Public source URL (optional)"), inpUrl);

            const fId = el("div", "bof-wb-field");
            const selId = el("select");
            [
                ["confirmed", "Confirmed match"],
                ["ambiguous", "Ambiguous"],
                ["not_checked", "Not checked"],
                ["rejected", "Rejected"]
            ].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; selId.append(o); });
            fId.append(el("label", "", "Business identity verification"), selId);

            const fOppCat = el("div", "bof-wb-field");
            const selOppCat = el("select");
            Object.entries(CATEGORY_LABELS).forEach(([v, l]) => { const o = el("option", "", l); o.value = v; selOppCat.append(o); });
            fOppCat.append(el("label", "", "Opportunity category"), selOppCat);

            const fBasis = el("div", "bof-wb-field");
            const inpBasis = el("input");
            inpBasis.type = "text";
            inpBasis.required = true;
            inpBasis.maxLength = 400;
            inpBasis.placeholder = "Why is this classification reliable?";
            fBasis.append(el("label", "", "Confidence basis"), inpBasis);

            const fObs = el("div", "bof-wb-field bof-wb-field-full");
            const inpObs = el("input");
            inpObs.type = "text";
            inpObs.required = true;
            inpObs.maxLength = 600;
            inpObs.placeholder = "Specific factual observation (e.g. No phone or WhatsApp link visible above the fold on mobile)";
            fObs.append(el("label", "", "Observation"), inpObs);

            const fExc = el("div", "bof-wb-field bof-wb-field-full");
            const inpExc = el("textarea");
            inpExc.rows = 2;
            inpExc.maxLength = 500;
            inpExc.placeholder = "Optional short supporting excerpt (max 500 characters)";
            fExc.append(el("label", "", "Supporting excerpt (optional)"), inpExc);

            const fAct = el("div", "bof-wb-form-actions bof-wb-field-full");
            const saveEvBtn = el("button", "bof-wb-primary-btn", "Append evidence record");
            saveEvBtn.type = "submit";
            const evMsg = el("span", "bof-wb-inline-status", "");
            fAct.append(saveEvBtn, evMsg);

            form.append(fCat, fCls, fUrl, fId, fOppCat, fBasis, fObs, fExc, fAct);
            form.addEventListener("submit", async (e) => {
                e.preventDefault();
                const rawUrl = inpUrl.value.trim();
                const safeUrl = rawUrl ? validatePublicHttpUrl(rawUrl) : "";
                if (rawUrl && !safeUrl) {
                    evMsg.textContent = "Enter a valid public HTTP or HTTPS URL (no localhost, IP literals or credentials).";
                    return;
                }
                saveEvBtn.disabled = true;
                evMsg.textContent = "Saving append-only evidence record...";
                try {
                    await apiFetch("/rest/v1/business_assessment_manual_evidence", {
                        method: "POST",
                        headers: { Prefer: "return=representation" },
                        body: JSON.stringify({
                            assessment_id: item.id,
                            source_category: selCat.value,
                            source_url: safeUrl || null,
                            evidence_classification: selCls.value,
                            identity_match_status: selId.value,
                            opportunity_category: selOppCat.value,
                            observation: inpObs.value.trim(),
                            confidence_basis: inpBasis.value.trim(),
                            supporting_excerpt: inpExc.value.trim() || null,
                            collection_method: "manual_analyst_review",
                            captured_by: state.adminUserId
                        })
                    });
                    evMsg.textContent = "Evidence appended.";
                    await loadWorkbenchData();
                } catch (err) {
                    evMsg.textContent = "Could not append evidence: " + err.message;
                } finally {
                    saveEvBtn.disabled = false;
                }
            });
            evFormWrap.append(form);
        }
        evSec.append(evFormWrap);
        els.detailContent.append(evSec);

        // Qualification & CRM Handoff
        const crmSec = el("section", "bof-section");
        crmSec.append(el("h3", "", "Prospect qualification and CRM lead conversion"));
        const box = el("div", "bof-crm-box");

        if (enquiry) {
            box.append(el("p", "", "Contact request received from " + (enquiry.name || "Respondent") +
                (enquiry.email ? " (" + enquiry.email + ")" : "") +
                (enquiry.phone ? " · " + enquiry.phone : "") + "."));
        } else {
            box.append(el("p", "bof-muted", "No public contact request attached. Researched businesses remain separated from CRM leads until an administrator explicitly qualifies and promotes them."));
        }

        if (item.lead_id) {
            const linkedP = el("p", "", "Linked to CRM Lead ID: " + item.lead_id + ". ");
            const openLead = el("a", "", "Open Leads in Admin Dashboard");
            openLead.href = "index.html#leads";
            linkedP.append(openLead);
            box.append(linkedP);
        } else {
            const duplicates = findPossibleDuplicateLeads(item);
            const matchIds = duplicates.map((d) => d.id);
            const dupWrap = el("div");
            if (duplicates.length) {
                dupWrap.append(el("p", "", "Possible matching CRM lead(s) found (" + duplicates.length + "). Review before creating a new lead or link directly:"));
                duplicates.forEach((d) => {
                    const row = el("div", "bof-crm-controls");
                    row.append(el("span", "", (d.business_name || d.contact_name) + " (" + d.status + ")"));
                    const linkBtn = el("button", "bof-wb-secondary-btn", "Link to this lead");
                    linkBtn.type = "button";
                    linkBtn.addEventListener("click", () => runConversion(item, "link_existing", d.id, matchIds, statusSpan));
                    row.append(linkBtn);
                    dupWrap.append(row);
                });
            }
            box.append(dupWrap);

            const controls = el("div", "bof-crm-controls");
            const qualSel = el("select");
            [
                ["researching", "Qualification: Researching"],
                ["qualified_for_outreach", "Qualification: Qualified for outreach"],
                ["nurture", "Qualification: Nurture"],
                ["disqualified", "Qualification: Disqualified"]
            ].forEach(([v, l]) => {
                const opt = el("option", "", l);
                opt.value = v;
                if ((item.qualification_status || "researching") === v) opt.selected = true;
                qualSel.append(opt);
            });

            const saveQualBtn = el("button", "bof-wb-secondary-btn", "Save qualification");
            saveQualBtn.type = "button";
            const statusSpan = el("span", "bof-wb-inline-status", "");
            saveQualBtn.addEventListener("click", async () => {
                saveQualBtn.disabled = true;
                try {
                    await apiFetch("/rest/v1/rpc/admin_update_business_assessment_qualification", {
                        method: "POST",
                        body: JSON.stringify({
                            p_assessment_id: item.id,
                            p_qualification_status: qualSel.value,
                            p_qualification_notes: null
                        })
                    });
                    statusSpan.textContent = "Qualification updated.";
                    await loadWorkbenchData();
                } catch (err) {
                    statusSpan.textContent = "Qualification RPC requires latest migration: " + err.message;
                } finally {
                    saveQualBtn.disabled = false;
                }
            });

            const convertBtn = el("button", "bof-wb-primary-btn", "Promote to CRM Lead");
            convertBtn.type = "button";
            convertBtn.addEventListener("click", () => runConversion(item, "create_new", null, matchIds, statusSpan));

            controls.append(qualSel, saveQualBtn, convertBtn, statusSpan);
            box.append(controls);
        }

        crmSec.append(box);
        els.detailContent.append(crmSec);
    }

    async function runConversion(item, action, targetLeadId, matchIds, statusEl) {
        statusEl.textContent = "Converting assessment to CRM lead...";
        try {
            // Try hardened 6-argument RPC first
            await apiFetch("/rest/v1/rpc/convert_business_assessment_to_lead", {
                method: "POST",
                body: JSON.stringify({
                    p_assessment_id: item.id,
                    p_action: action,
                    p_target_lead_id: targetLeadId,
                    p_notes: "Promoted from BOF Research Workbench.",
                    p_confirmed_match_ids: matchIds,
                    p_allow_internal_promotion: item.discovery_origin === "internal_research"
                })
            });
            statusEl.textContent = "Lead linked successfully.";
            await loadWorkbenchData();
        } catch (firstErr) {
            // Graceful fallback to live 5-argument RPC if production migration is still pending
            try {
                await apiFetch("/rest/v1/rpc/convert_business_assessment_to_lead", {
                    method: "POST",
                    body: JSON.stringify({
                        p_assessment_id: item.id,
                        p_action: action,
                        p_target_lead_id: targetLeadId,
                        p_notes: "Promoted from BOF Research Workbench."
                    })
                });
                statusEl.textContent = "Lead linked successfully.";
                await loadWorkbenchData();
            } catch (fallbackErr) {
                statusEl.textContent = "Conversion failed: " + (fallbackErr.message || firstErr.message);
            }
        }
    }

    function bindEvents() {
        if (els.openNewBtn && els.newPanel) {
            els.openNewBtn.addEventListener("click", () => {
                els.newPanel.hidden = false;
                const firstInput = document.getElementById("bof-new-trading-name");
                if (firstInput) firstInput.focus();
            });
        }
        if (els.closeNewBtn && els.newPanel) {
            els.closeNewBtn.addEventListener("click", () => {
                els.newPanel.hidden = true;
            });
        }
        if (els.refreshBtn) {
            els.refreshBtn.addEventListener("click", () => loadWorkbenchData());
        }
        if (els.searchInput) {
            els.searchInput.addEventListener("input", () => {
                state.search = els.searchInput.value || "";
                renderList();
            });
        }
        els.filterButtons.forEach((btn) => {
            btn.addEventListener("click", () => {
                state.filter = btn.getAttribute("data-bof-filter") || "all";
                els.filterButtons.forEach((other) => other.setAttribute("aria-pressed", String(other === btn)));
                renderList();
            });
        });

        if (els.newForm) {
            els.newForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const fd = new FormData(els.newForm);
                const websiteRaw = String(fd.get("website_url") || "").trim();
                const gbpRaw = String(fd.get("google_business_url") || "").trim();
                const socialRaw = String(fd.get("social_url") || "").trim();
                const otherRaw = String(fd.get("other_source_url") || "").trim();

                const urls = {
                    website_url: websiteRaw ? validatePublicHttpUrl(websiteRaw) : "",
                    google_business_url: gbpRaw ? validatePublicHttpUrl(gbpRaw) : "",
                    social_url: socialRaw ? validatePublicHttpUrl(socialRaw) : "",
                    other_source_url: otherRaw ? validatePublicHttpUrl(otherRaw) : ""
                };
                if ((websiteRaw && !urls.website_url) || (gbpRaw && !urls.google_business_url) ||
                    (socialRaw && !urls.social_url) || (otherRaw && !urls.other_source_url)) {
                    if (els.newStatus) els.newStatus.textContent = "All supplied URLs must be valid public HTTP or HTTPS addresses.";
                    return;
                }

                const input = {
                    business_name: String(fd.get("business_name") || "").trim(),
                    registered_name: String(fd.get("registered_name") || "").trim(),
                    industry: String(fd.get("industry") || "other"),
                    business_model: String(fd.get("business_model") || "hybrid"),
                    location: String(fd.get("location") || "").trim(),
                    qualification_notes: String(fd.get("qualification_notes") || "").trim(),
                    website_url: urls.website_url,
                    google_business_url: urls.google_business_url,
                    social_url: urls.social_url,
                    other_source_url: urls.other_source_url
                };

                const baseline = buildDeterministicInternalBaseline(input);
                if (els.newStatus) els.newStatus.textContent = "Creating intelligence dossier...";
                try {
                    const newId = await apiFetch("/rest/v1/rpc/admin_create_internal_business_discovery", {
                        method: "POST",
                        body: JSON.stringify({
                            p_business_name: input.business_name,
                            p_industry: input.industry,
                            p_business_profile: {
                                business_name: input.business_name,
                                registered_name: input.registered_name,
                                location: input.location,
                                business_model: input.business_model
                            },
                            p_public_presence_urls: urls,
                            p_findings: baseline.findings,
                            p_report: baseline.report,
                            p_qualification_notes: input.qualification_notes || null
                        })
                    });
                    els.newForm.reset();
                    if (els.newPanel) els.newPanel.hidden = true;
                    if (els.newStatus) els.newStatus.textContent = "";
                    state.selectedId = newId;
                    await loadWorkbenchData();
                } catch (err) {
                    if (els.newStatus) {
                        els.newStatus.textContent = "Internal discovery RPC requires migration 20270102090000 to be applied: " + err.message;
                    }
                }
            });
        }
    }

    async function init() {
        bindEvents();
        const ok = await verifyAdminSession();
        if (ok) await loadWorkbenchData();
    }

    init();
})();
