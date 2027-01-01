/* Swayphics Business Opportunity Finder — Public Guided Diagnostic
   Persists completed diagnostics to Swayphics Supabase Edge Function
   (submit-business-assessment) and renders evidence-graded opportunity reports
   exclusively via DOM textContent nodes (zero raw HTML string injection). */

(function () {
    "use strict";

    const ASSESSMENT_ENDPOINT = "https://swayphics.co.za/api/bof/assessments";
    const PUBLIC_ASSESSMENT_VERSION = "bof-v2";
    const INSPECTION_CONSENT_VERSION = "bof-public-presence-manual-v2";

    const STEP_LABELS = [
        "Business context",
        "Customer discovery",
        "Contact and booking",
        "Customer journey friction",
        "90-day priority"
    ];

    const CATEGORY_LABELS = {
        customer_acquisition: "Customer acquisition",
        conversion_architecture: "Conversion architecture",
        operations_and_response: "Operations and response",
        brand_and_credibility: "Brand and credibility",
        retention_and_reputation: "Retention and reputation",
        competitive_advantage: "Competitive advantage"
    };

    const SWAYPHICS_CATALOGUE = {
        starter_package: { title: "Starter Package", investment: "R3,499", href: "/#services", description: "Brand identity foundations, stationery and administrative company-registration assistance (CIPC fees separate)." },
        launch_package: { title: "Launch Package", investment: "R9,499", href: "/#services", description: "Starter foundations plus a focused Launch Page website, Google Business Profile setup and professional email setup." },
        growth_package: { title: "Growth Package", investment: "R15,499", href: "/#services", description: "Launch foundations plus WhatsApp Business setup, AI customer reply setup, review collection, digital business card and 1 month Basic Website Care." },
        website: { title: "Website Design & Development", investment: "From R4,500 (or Launch R9,499)", href: "/services/website-design/", description: "Bring key business information, services and enquiry routes into one mobile-first online destination." },
        google: { title: "Google Business Profile Setup", investment: "R850", href: "/services/google-business-profile/", description: "Set up or improve the business information customers see when searching on Google and Google Maps." },
        booking: { title: "Booking / Appointment Systems", investment: "R1,500 to R3,000", href: "/services/booking-systems/", description: "Give customers a structured route to request or schedule appointments." },
        replies: { title: "AI Customer Reply Setup", investment: "R2,500 to R4,500", href: "/services/ai-customer-replies/", description: "Handle common WhatsApp and enquiry questions consistently with clear human handover." },
        reviews: { title: "Review Collection System", investment: "R850 to R1,500", href: "/services/review-collection/", description: "Create a repeatable post-service process to invite genuine customer reviews." },
        brand_identity: { title: "Brand Identity Design", investment: "From R2,200 (or Starter R3,499)", href: "/services/brand-identity/", description: "Establish a cohesive visual identity across digital profiles, proposals and stationery." },
        professional_email: { title: "Professional Email Setup", investment: "R450 to R850", href: "/services/professional-email-setup/", description: "Move customer communications onto a custom domain mailbox." },
        digital_card: { title: "Digital Business Card / Link-in-Bio", investment: "R450 to R850", href: "/services/digital-business-card/", description: "Share one mobile-friendly hub for calls, WhatsApp, services and links." },
        website_maintenance: { title: "Website Maintenance & Care", investment: "R650 to R1,000 / month", href: "/services/website-maintenance/", description: "Ongoing updates, uptime checks and conversion refinements for an existing site." }
    };

    const state = {
        step: 1,
        submissionKey: "",
        assessmentId: "",
        reportAccessToken: "",
        latestReport: null
    };

    const els = {
        intro: document.getElementById("bof-intro"),
        startBtn: document.getElementById("bof-start-btn"),
        wizardSection: document.getElementById("bof-wizard-section"),
        form: document.getElementById("bof-diagnostic-form"),
        steps: Array.from(document.querySelectorAll("[data-bof-step]")),
        progressLabel: document.getElementById("bof-progress-label"),
        progressContext: document.getElementById("bof-progress-context"),
        progressFill: document.getElementById("bof-progress-fill"),
        stepError: document.getElementById("bof-step-error"),
        prevBtn: document.getElementById("bof-prev-btn"),
        nextBtn: document.getElementById("bof-next-btn"),
        submitBtn: document.getElementById("bof-submit-btn"),
        reportSection: document.getElementById("bof-report-section"),
        reportMeta: document.getElementById("bof-report-meta"),
        evidenceBanner: document.getElementById("bof-evidence-banner"),
        reportBody: document.getElementById("bof-report-body"),
        copyReportBtn: document.getElementById("bof-copy-report"),
        copyLinkBtn: document.getElementById("bof-copy-link"),
        printBtn: document.getElementById("bof-print-report"),
        restartBtn: document.getElementById("bof-restart-btn"),
        contactForm: document.getElementById("bof-contact-form"),
        contactSubmit: document.getElementById("bof-contact-submit"),
        contactStatus: document.getElementById("bof-contact-status")
    };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function createUuid() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return window.crypto.randomUUID();
        }
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
    }

    function showStepError(message) {
        if (!els.stepError) return;
        if (!message) {
            els.stepError.hidden = true;
            els.stepError.textContent = "";
            return;
        }
        els.stepError.textContent = message;
        els.stepError.hidden = false;
    }

    function showStep(stepNumber) {
        state.step = stepNumber;
        showStepError("");
        els.steps.forEach((stepEl) => {
            const idx = Number(stepEl.getAttribute("data-bof-step"));
            stepEl.hidden = idx !== stepNumber;
        });
        if (els.progressLabel) els.progressLabel.textContent = "Step " + stepNumber + " of " + els.steps.length;
        if (els.progressContext) els.progressContext.textContent = STEP_LABELS[stepNumber - 1] || "";
        if (els.progressFill) els.progressFill.style.transform = "scaleX(" + (stepNumber / els.steps.length) + ")";
        if (els.prevBtn) els.prevBtn.hidden = stepNumber === 1;
        if (els.nextBtn) els.nextBtn.hidden = stepNumber === els.steps.length;
        if (els.submitBtn) els.submitBtn.hidden = stepNumber !== els.steps.length;
    }

    function getCheckedValues(name) {
        return Array.from(document.querySelectorAll('input[name="' + name + '"]:checked')).map((i) => i.value);
    }

    function validatePublicUrlOptional(value) {
        const cleaned = String(value || "").trim();
        if (!cleaned) return "";
        if (window.BOFDiscoveryCore && typeof window.BOFDiscoveryCore.validateIntake === "function") {
            const check = window.BOFDiscoveryCore.validateIntake({ identifier: cleaned, location: "ZA" });
            if (!check.ok || check.value.identifier_type !== "public_url") return null;
            return check.value.canonical_url;
        }
        try {
            const u = new URL(cleaned);
            if (u.protocol !== "http:" && u.protocol !== "https:") return null;
            if (u.username || u.password || u.hostname === "localhost" || !u.hostname.includes(".")) return null;
            return u.toString();
        } catch {
            return null;
        }
    }

    function validateStep(stepNumber) {
        if (stepNumber === 1) {
            const industry = (document.getElementById("bof-industry") || {}).value || "";
            if (!industry) return "Select the industry that best describes your business.";
        }
        if (stepNumber === 2) {
            if (getCheckedValues("discovery").length < 1) return "Select at least one way customers currently find your business.";
        }
        if (stepNumber === 3) {
            if (getCheckedValues("contactMethods").length < 1) return "Select at least one customer contact or booking channel.";
        }
        if (stepNumber === 4) {
            const friction = getCheckedValues("friction");
            if (friction.length < 1) return "Select at least one friction area (or choose 'I am not sure yet').";
            if (friction.length > 4) return "Select up to four priority friction areas.";
        }
        if (stepNumber === 5) {
            if (getCheckedValues("priority").length !== 1) return "Choose your main 90-day priority.";
            const wUrl = (document.getElementById("bof-opt-website") || {}).value || "";
            const gUrl = (document.getElementById("bof-opt-gbp") || {}).value || "";
            if (wUrl.trim() && !validatePublicUrlOptional(wUrl)) return "Enter a valid public website URL starting with https:// or leave it blank.";
            if (gUrl.trim() && !validatePublicUrlOptional(gUrl)) return "Enter a valid public Google Business Profile URL or leave it blank.";
        }
        return "";
    }

    function buildSixCategoryEnrichment(answers, businessName, location) {
        const strengths = [];
        const opportunities = [];
        const serviceKeys = new Set();

        const hasWebsite = answers.discovery.includes("website");
        const noWebsite = answers.discovery.includes("no_website") && !hasWebsite;
        const hasGbp = answers.discovery.includes("google_business");
        const usesWhatsappOrDm = answers.contactMethods.some((c) => c === "whatsapp" || c === "social_dm");

        if (answers.discovery.includes("word_of_mouth")) {
            strengths.push({
                title: "Existing word-of-mouth referral trust",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "Reported as an active discovery channel.",
                detail: "Referrals show customers already value your delivery. Digital channels should reinforce that trust rather than replace it."
            });
        }
        if (hasWebsite) {
            strengths.push({
                title: "Owned website destination already in place",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "Website reported as active (not independently inspected during this assessment).",
                detail: "Having an owned domain gives you a central destination for search and social visitors."
            });
        }
        if (hasGbp) {
            strengths.push({
                title: "Google Search / Maps presence active",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "Reported as an active discovery channel.",
                detail: "Local search visibility is already working for you; focus on keeping details and reviews fresh."
            });
        }

        if (!hasGbp && (answers.friction.includes("hard_to_find") || answers.priority === "visibility")) {
            opportunities.push({
                category: "customer_acquisition",
                title: "Improve local discoverability on Google Search and Maps",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "Google Search / Maps was not selected among active discovery channels.",
                implication: "Prospective customers searching locally cannot easily verify your hours, service area, reviews or contact buttons.",
                action: "Claim and complete a Google Business Profile with verified categories, photos, service descriptions and direct contact links."
            });
            serviceKeys.add("google");
        }

        if (noWebsite || (!hasWebsite && (answers.friction.includes("offer_clarity") || answers.priority === "credibility" || answers.priority === "enquiries"))) {
            opportunities.push({
                category: "conversion_architecture",
                title: "Create one clear online destination for services and enquiries",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "No active website reported alongside offer-clarity, credibility or enquiry goals.",
                implication: "Without an owned destination, new prospects must ask basic questions over messages before deciding whether to enquire.",
                action: "Launch a focused mobile-first website explaining what you offer, who you serve and one clear next step."
            });
            serviceKeys.add("website");
            if (!hasGbp) serviceKeys.add("launch_package");
        } else if (hasWebsite && (answers.friction.includes("offer_clarity") || answers.priority === "enquiries")) {
            opportunities.push({
                category: "conversion_architecture",
                title: "Sharpen offer clarity and enquiry pathways on your existing website",
                classification: "Inferred",
                confidence: "Exploratory",
                basis: "Inferred from reported offer-clarity friction; a direct review of your live pages is needed to confirm exact layout issues.",
                implication: "Visitors who cannot confirm services, coverage and next steps quickly often leave without reaching out.",
                action: "Review your homepage hero, service descriptions and mobile contact buttons to remove unnecessary friction."
            });
            serviceKeys.add("website_maintenance");
        }

        if (answers.friction.includes("booking_admin") || answers.priority === "booking") {
            opportunities.push({
                category: "operations_and_response",
                title: "Simplify appointment bookings and scheduling",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "Booking administration friction or booking priority selected.",
                implication: "Manual back-and-forth over messages slows down confirmations and leads to drop-offs outside business hours.",
                action: "Add a structured booking or appointment request flow with clear availability rules and confirmations."
            });
            serviceKeys.add("booking");
        }

        if (usesWhatsappOrDm && (answers.friction.includes("missed_followups") || answers.friction.includes("repeated_questions") || answers.priority === "responses")) {
            opportunities.push({
                category: "operations_and_response",
                title: "Standardise fast replies for WhatsApp and social enquiries",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "WhatsApp/DM channels reported alongside follow-up or repetitive-question friction.",
                implication: "Delayed responses to common pricing and availability questions allow warm enquiries to move on.",
                action: "Implement an assisted first-response workflow for common questions with clean human handover."
            });
            serviceKeys.add("replies");
        }

        if (answers.friction.includes("trust") || answers.priority === "credibility") {
            opportunities.push({
                category: "brand_and_credibility",
                title: "Align visual identity and professional contact touchpoints",
                classification: "Self-reported",
                confidence: "Medium",
                basis: "Trust or professional presentation selected as a key priority.",
                implication: "Inconsistent visuals or informal contact channels can make first-time buyers hesitate.",
                action: "Standardise your visual identity, custom-domain email and shareable digital contact card."
            });
            serviceKeys.add("brand_identity");
            serviceKeys.add("professional_email");
            serviceKeys.add("digital_card");
        }

        if (answers.friction.includes("repeat_business") || answers.friction.includes("trust") || answers.priority === "retention") {
            opportunities.push({
                category: "retention_and_reputation",
                title: "Build a repeatable customer review and referral habit",
                classification: "Inferred",
                confidence: "Medium",
                basis: "Inferred from trust and repeat-business goals.",
                implication: "Satisfied customers rarely leave reviews unless invited at the right moment with a simple link.",
                action: "Send a direct post-service review link and follow-up message after completed jobs."
            });
            serviceKeys.add("reviews");
        }

        if (serviceKeys.has("website") && serviceKeys.has("google") && (serviceKeys.has("replies") || serviceKeys.has("reviews"))) {
            serviceKeys.add("growth_package");
        }

        if (opportunities.length === 0) {
            opportunities.push({
                category: "conversion_architecture",
                title: "Run a structured baseline check of your customer enquiry flow",
                classification: "Inferred",
                confidence: "Exploratory",
                basis: "Exploratory priority selected without a single bottleneck.",
                implication: "Testing how a new customer discovers and contacts your business typically surfaces immediate wins.",
                action: "Walk through your primary contact channel on a mobile phone and remove any unclear steps."
            });
            serviceKeys.add("digital_card");
        }

        return {
            business_name: businessName || "Your business",
            location: location || "",
            generated_at: new Date().toISOString(),
            strengths,
            opportunities,
            recommended_services: [...serviceKeys]
                .filter((k) => Object.hasOwn(SWAYPHICS_CATALOGUE, k))
                .slice(0, 5)
                .map((k) => SWAYPHICS_CATALOGUE[k])
        };
    }

    function encodeRevisitPayload(reportObj) {
        try {
            const compact = {
                id: state.assessmentId || "",
                bn: reportObj.business_name,
                loc: reportObj.location,
                at: reportObj.generated_at,
                str: reportObj.strengths,
                opp: reportObj.opportunities,
                svc: reportObj.recommended_services
            };
            const bytes = new TextEncoder().encode(JSON.stringify(compact));
            let bin = "";
            bytes.forEach((b) => { bin += String.fromCharCode(b); });
            return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        } catch {
            return "";
        }
    }

    function decodeRevisitPayload(encoded) {
        try {
            const padded = encoded.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (encoded.length % 4)) % 4);
            const bin = atob(padded);
            const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
            const data = JSON.parse(new TextDecoder().decode(bytes));
            if (!data || !Array.isArray(data.opp)) return null;
            return {
                assessment_id: typeof data.id === "string" ? data.id : "",
                business_name: String(data.bn || "Your business"),
                location: String(data.loc || ""),
                generated_at: String(data.at || ""),
                strengths: Array.isArray(data.str) ? data.str : [],
                opportunities: data.opp,
                recommended_services: Array.isArray(data.svc) ? data.svc : []
            };
        } catch {
            return null;
        }
    }

    function renderReport(reportObj) {
        state.latestReport = reportObj;
        if (els.intro) els.intro.hidden = true;
        if (els.wizardSection) els.wizardSection.hidden = true;
        if (els.reportSection) els.reportSection.hidden = false;

        if (els.reportMeta) {
            const parts = [reportObj.business_name || "Your business"];
            if (reportObj.location) parts.push(reportObj.location);
            if (state.assessmentId) parts.push("Reference: " + state.assessmentId);
            els.reportMeta.textContent = parts.join(" · ");
        }

        if (els.evidenceBanner) {
            els.evidenceBanner.textContent =
                "Evidence notice: This report is generated deterministically from your submitted answers. " +
                "All findings below are labelled as Self-reported or Inferred. No automated website, Google Business Profile or social-media crawl was performed during this submission.";
        }

        if (!els.reportBody) return;
        els.reportBody.replaceChildren();

        // Strengths
        if (Array.isArray(reportObj.strengths) && reportObj.strengths.length) {
            const sec = el("section", "bof-report-block");
            sec.append(el("h3", "", "What is already working"));
            const stack = el("div", "bof-item-stack");
            reportObj.strengths.forEach((s) => {
                const card = el("article", "bof-item-card");
                const head = el("div", "bof-item-head");
                head.append(el("strong", "", s.title));
                const tags = el("div", "bof-tag-list");
                const strengthCls = s.classification || (s.evidence_classification === "self_reported" ? "Self-reported" : s.evidence_classification) || "Self-reported";
                tags.append(el("span", "bof-tag", strengthCls));
                tags.append(el("span", "bof-tag", "Confidence: " + (s.confidence || "Medium")));
                head.append(tags);
                card.append(head);
                if (s.detail) card.append(el("p", "", s.detail));
                const strengthBasis = s.basis || s.confidence_basis;
                if (strengthBasis) card.append(el("p", "bof-item-basis", "Basis: " + strengthBasis));
                stack.append(card);
            });
            sec.append(stack);
            els.reportBody.append(sec);
        }

        // Opportunities
        const oppSec = el("section", "bof-report-block");
        oppSec.append(el("h3", "", "Priority business opportunities"));
        const oppStack = el("div", "bof-item-stack");
        (reportObj.opportunities || []).forEach((o) => {
            const card = el("article", "bof-item-card");
            const head = el("div", "bof-item-head");
            head.append(el("strong", "", o.title));
            const tags = el("div", "bof-tag-list");
            tags.append(el("span", "bof-tag", CATEGORY_LABELS[o.category] || o.category || "Opportunity"));
            const rawCls = o.classification || o.evidence_classification || "Self-reported";
            const cls = rawCls === "inferred" ? "Inferred" : (rawCls === "self_reported" ? "Self-reported" : rawCls);
            tags.append(el("span", "bof-tag" + (cls === "Inferred" ? " bof-tag--inferred" : ""), cls));
            tags.append(el("span", "bof-tag", "Confidence: " + (o.confidence || "Medium")));
            head.append(tags);
            card.append(head);
            if (o.implication) card.append(el("p", "", o.implication));
            const nextAction = o.action || o.recommended_action;
            if (nextAction) card.append(el("p", "", "Practical next step: " + nextAction));
            const oppBasis = o.basis || o.confidence_basis;
            if (oppBasis) card.append(el("p", "bof-item-basis", "Evidence basis: " + oppBasis));
            oppStack.append(card);
        });
        oppSec.append(oppStack);
        els.reportBody.append(oppSec);

        // Recommended Swayphics Services
        if (Array.isArray(reportObj.recommended_services) && reportObj.recommended_services.length) {
            const svcSec = el("section", "bof-report-block");
            svcSec.append(el("h3", "", "Swayphics services aligned to these opportunities"));
            const table = el("table", "bof-service-table");
            const thead = el("thead");
            const trH = el("tr");
            ["Service or package", "Investment", "How it helps"].forEach((h) => trH.append(el("th", "", h)));
            thead.append(trH);
            table.append(thead);
            const tbody = el("tbody");
            reportObj.recommended_services.forEach((svc) => {
                const tr = el("tr");
                const tdName = el("td");
                if (svc.href && svc.href.startsWith("/")) {
                    const a = el("a", "", svc.title);
                    a.href = svc.href;
                    tdName.append(a);
                } else {
                    tdName.textContent = svc.title || "";
                }
                tr.append(tdName);
                tr.append(el("td", "", svc.investment || "Per written quotation"));
                tr.append(el("td", "", svc.description || ""));
                tbody.append(tr);
            });
            table.append(tbody);
            svcSec.append(table);
            els.reportBody.append(svcSec);
        }

        if (state.reportAccessToken && window.history && typeof window.history.replaceState === "function") {
            window.history.replaceState(null, "", "#report_token=" + encodeURIComponent(state.reportAccessToken));
        } else {
            const encoded = encodeRevisitPayload(reportObj);
            if (encoded && window.history && typeof window.history.replaceState === "function") {
                window.history.replaceState(null, "", "#report=" + encoded);
            }
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function buildPlainTextSummary(reportObj) {
        const lines = [
            "SWAYPHICS BUSINESS OPPORTUNITY REPORT",
            "Business: " + (reportObj.business_name || "Your business"),
            reportObj.location ? ("Location: " + reportObj.location) : "",
            state.assessmentId ? ("Assessment reference: " + state.assessmentId) : "",
            "",
            "EVIDENCE NOTICE: Generated from your submitted answers (Self-reported / Inferred). No automated external scan was performed.",
            ""
        ].filter((line, idx) => line !== "" || idx >= 3);

        if (reportObj.strengths && reportObj.strengths.length) {
            lines.push("WHAT IS ALREADY WORKING:");
            reportObj.strengths.forEach((s) => lines.push("- " + s.title + " (" + s.classification + ")"));
            lines.push("");
        }
        lines.push("PRIORITY OPPORTUNITIES:");
        (reportObj.opportunities || []).forEach((o) => {
            lines.push("- " + o.title + " [" + (CATEGORY_LABELS[o.category] || o.category) + " | " + o.classification + " | Confidence: " + o.confidence + "]");
            if (o.action) lines.push("  Next step: " + o.action);
        });
        lines.push("");
        if (reportObj.recommended_services && reportObj.recommended_services.length) {
            lines.push("RELEVANT SWAYPHICS SERVICES:");
            reportObj.recommended_services.forEach((s) => lines.push("- " + s.title + " (Investment: " + s.investment + ")"));
        }
        return lines.join("\n");
    }

    async function handleAssessmentSubmit(event) {
        event.preventDefault();
        const err = validateStep(5);
        if (err) {
            showStepError(err);
            return;
        }
        showStepError("");

        const businessName = ((document.getElementById("bof-business-name") || {}).value || "").trim();
        const location = ((document.getElementById("bof-location") || {}).value || "").trim();
        const industry = (document.getElementById("bof-industry") || {}).value || "";
        const discovery = getCheckedValues("discovery");
        const contactMethods = getCheckedValues("contactMethods");
        const friction = getCheckedValues("friction");
        const priority = getCheckedValues("priority")[0] || "exploring";
        const hpWebsite = ((document.getElementById("bof-hp-website") || {}).value || "").trim();
        const optWebsite = validatePublicUrlOptional((document.getElementById("bof-opt-website") || {}).value || "") || "";
        const optGbp = validatePublicUrlOptional((document.getElementById("bof-opt-gbp") || {}).value || "") || "";
        const inspectionConsent = Boolean((document.getElementById("bof-inspection-consent") || {}).checked);

        if (!state.submissionKey) state.submissionKey = createUuid();

        if (els.submitBtn) {
            els.submitBtn.disabled = true;
            els.submitBtn.textContent = "Generating report...";
        }

        const payload = {
            action: "complete_assessment",
            assessment_version: PUBLIC_ASSESSMENT_VERSION,
            submission_key: state.submissionKey,
            website: hpWebsite,
            business_profile: {
                business_name: businessName,
                location: location
            },
            public_presence_urls: {
                website_url: optWebsite,
                google_business_url: optGbp
            },
            inspection_consent_granted: inspectionConsent,
            inspection_consent_version: inspectionConsent ? INSPECTION_CONSENT_VERSION : null,
            responses: [
                { question_id: "industry", answer: industry },
                { question_id: "discovery", answer: discovery },
                { question_id: "contactMethods", answer: contactMethods },
                { question_id: "friction", answer: friction },
                { question_id: "priority", answer: priority }
            ]
        };

        try {
            const resp = await fetch(ASSESSMENT_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            const data = await resp.json();
            if (!resp.ok || !data || data.error) {
                throw new Error((data && data.error) || "Unable to save your assessment right now. Please try again.");
            }
            state.assessmentId = data.assessment_id || "";
            state.reportAccessToken = data.report_access_token || "";
            const reportToRender = (data.report && Array.isArray(data.report.opportunities) && data.report.opportunities.length)
                ? data.report
                : buildSixCategoryEnrichment({ industry, discovery, contactMethods, friction, priority }, businessName, location);
            renderReport(reportToRender);
        } catch (submitErr) {
            showStepError(submitErr.message || "We could not generate your report right now. Please try again.");
        } finally {
            if (els.submitBtn) {
                els.submitBtn.disabled = false;
                els.submitBtn.textContent = "Generate opportunity report";
            }
        }
    }

    async function handleContactSubmit(event) {
        event.preventDefault();
        if (!els.contactStatus) return;
        const consent = Boolean((document.getElementById("bof-contact-consent") || {}).checked);
        const name = ((document.getElementById("bof-contact-name") || {}).value || "").trim();
        const email = ((document.getElementById("bof-contact-email") || {}).value || "").trim();
        const phone = ((document.getElementById("bof-contact-phone") || {}).value || "").trim();
        const preferred = (document.getElementById("bof-contact-channel") || {}).value || "whatsapp";
        const message = ((document.getElementById("bof-contact-message") || {}).value || "").trim();

        if (!consent) {
            els.contactStatus.textContent = "Please tick the consultation consent box before sending.";
            els.contactStatus.className = "bof-inline-status is-error";
            return;
        }
        if (name.length < 2 || (!email && !phone)) {
            els.contactStatus.textContent = "Enter your name and either an email address or phone/WhatsApp number.";
            els.contactStatus.className = "bof-inline-status is-error";
            return;
        }
        if (!state.assessmentId || !state.submissionKey) {
            els.contactStatus.textContent = "To attach a consultation request, complete a fresh assessment or contact us via /#contact.";
            els.contactStatus.className = "bof-inline-status is-error";
            return;
        }

        if (els.contactSubmit) els.contactSubmit.disabled = true;
        els.contactStatus.textContent = "Sending consultation request...";
        els.contactStatus.className = "bof-inline-status";

        try {
            const resp = await fetch(ASSESSMENT_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "request_contact",
                    assessment_id: state.assessmentId,
                    submission_key: state.submissionKey,
                    contact_name: name,
                    email: email,
                    phone: phone,
                    preferred_contact_method: preferred,
                    message: message
                })
            });
            const data = await resp.json();
            if (!resp.ok || !data || data.error) {
                throw new Error((data && data.error) || "Could not submit your request right now.");
            }
            els.contactStatus.textContent = "Consultation request received. Swayphics will follow up via your preferred channel.";
            els.contactStatus.className = "bof-inline-status";
            if (els.contactForm) els.contactForm.reset();
        } catch (err) {
            els.contactStatus.textContent = err.message || "Could not send request right now.";
            els.contactStatus.className = "bof-inline-status is-error";
        } finally {
            if (els.contactSubmit) els.contactSubmit.disabled = false;
        }
    }

    function init() {
        if (els.startBtn) {
            els.startBtn.addEventListener("click", () => {
                state.submissionKey = createUuid();
                if (els.intro) els.intro.hidden = true;
                if (els.wizardSection) els.wizardSection.hidden = false;
                showStep(1);
                const firstField = document.getElementById("bof-business-name");
                if (firstField) firstField.focus();
            });
        }
        if (els.prevBtn) {
            els.prevBtn.addEventListener("click", () => {
                if (state.step > 1) showStep(state.step - 1);
            });
        }
        if (els.nextBtn) {
            els.nextBtn.addEventListener("click", () => {
                const err = validateStep(state.step);
                if (err) {
                    showStepError(err);
                    return;
                }
                showStep(state.step + 1);
            });
        }
        if (els.form) els.form.addEventListener("submit", handleAssessmentSubmit);
        if (els.contactForm) els.contactForm.addEventListener("submit", handleContactSubmit);

        if (els.copyReportBtn) {
            els.copyReportBtn.addEventListener("click", async () => {
                if (!state.latestReport) return;
                try {
                    await navigator.clipboard.writeText(buildPlainTextSummary(state.latestReport));
                    els.copyReportBtn.textContent = "Summary copied";
                    setTimeout(() => { els.copyReportBtn.textContent = "Copy summary"; }, 2000);
                } catch {
                    els.copyReportBtn.textContent = "Copy unavailable";
                }
            });
        }
        if (els.copyLinkBtn) {
            els.copyLinkBtn.addEventListener("click", async () => {
                try {
                    await navigator.clipboard.writeText(window.location.href);
                    els.copyLinkBtn.textContent = "Revisit link copied";
                    setTimeout(() => { els.copyLinkBtn.textContent = "Copy revisit link"; }, 2000);
                } catch {
                    els.copyLinkBtn.textContent = "Copy unavailable";
                }
            });
        }
        if (els.printBtn) {
            els.printBtn.addEventListener("click", () => window.print());
        }
        if (els.restartBtn) {
            els.restartBtn.addEventListener("click", () => {
                state.assessmentId = "";
                state.submissionKey = createUuid();
                state.latestReport = null;
                if (els.form) els.form.reset();
                if (els.reportSection) els.reportSection.hidden = true;
                if (els.wizardSection) els.wizardSection.hidden = false;
                if (window.history && typeof window.history.replaceState === "function") {
                    window.history.replaceState(null, "", window.location.pathname);
                }
                showStep(1);
            });
        }

        // Support revisiting a persisted report via secure token (#report_token=...) or encoded fragment (#report=...)
        if (window.location.hash && window.location.hash.startsWith("#report_token=")) {
            const token = decodeURIComponent(window.location.hash.slice("#report_token=".length)).trim();
            if (/^[a-f0-9]{64}$/i.test(token)) {
                fetch(ASSESSMENT_ENDPOINT, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "lookup_report", report_access_token: token })
                })
                    .then((resp) => resp.json().then((data) => ({ ok: resp.ok, data })))
                    .then(({ ok, data }) => {
                        if (!ok || !data || !data.report) return;
                        state.assessmentId = data.assessment_id || "";
                        state.reportAccessToken = token;
                        renderReport(data.report);
                    })
                    .catch(() => {});
            }
        } else if (window.location.hash && window.location.hash.startsWith("#report=")) {
            const decoded = decodeRevisitPayload(window.location.hash.slice("#report=".length));
            if (decoded) {
                state.assessmentId = decoded.assessment_id || "";
                renderReport(decoded);
            }
        }
    }

    init();
})();
