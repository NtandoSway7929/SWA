/* Swayphics BOF -> CRM & Proposal Builder Handoff Bridge
   Displays an immutable BOF assessment snapshot banner inside the Admin Dashboard
   when navigating from "Draft proposal from BOF" (index.html#proposal-from-bof=<id>),
   and exposes lead-linked BOF history lookup without duplicating the CRM or proposal engine. */

(function () {
    "use strict";

    const STORAGE_KEY = "swayphics_bof_proposal_snapshot";

    function el(tag, text, styles) {
        const node = document.createElement(tag);
        if (text !== undefined && text !== null) node.textContent = String(text);
        if (styles) Object.assign(node.style, styles);
        return node;
    }

    function readPendingSnapshot() {
        try {
            const raw = sessionStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || !parsed.assessment_id) return null;
            return parsed;
        } catch {
            return null;
        }
    }

    function buildProposalBriefText(snapshot) {
        const lines = [
            "BOF ASSESSMENT SNAPSHOT (IMMUTABLE REFERENCE: " + snapshot.assessment_id + ")",
            "Business: " + (snapshot.business_name || "Prospect"),
            "Captured: " + (snapshot.captured_at || ""),
            ""
        ];
        if (Array.isArray(snapshot.strengths) && snapshot.strengths.length) {
            lines.push("VERIFIED STRENGTHS TO PRESERVE:");
            snapshot.strengths.forEach((s) => lines.push("- " + (s.title || "")));
            lines.push("");
        }
        if (Array.isArray(snapshot.opportunities) && snapshot.opportunities.length) {
            lines.push("EVIDENCE-BACKED OPPORTUNITIES:");
            snapshot.opportunities.forEach((o) => {
                lines.push("- " + (o.title || "") + " [" + (o.evidence_classification || "self_reported") + "]");
                if (o.recommended_action) lines.push("  Action: " + o.recommended_action);
            });
            lines.push("");
        }
        if (Array.isArray(snapshot.observed_evidence) && snapshot.observed_evidence.length) {
            lines.push("OBSERVED PUBLIC EVIDENCE:");
            snapshot.observed_evidence.forEach((ev) => {
                lines.push("- " + ev.observation + (ev.source_url ? " (" + ev.source_url + ")" : ""));
            });
            lines.push("");
        }
        if (Array.isArray(snapshot.recommended_services) && snapshot.recommended_services.length) {
            lines.push("RECOMMENDED SWAYPHICS SERVICES (INVESTMENT GUIDE):");
            snapshot.recommended_services.forEach((svc) => {
                lines.push("- " + svc.title + (svc.investment ? " | Investment: " + svc.investment : ""));
            });
        }
        return lines.join("\n");
    }

    function renderHandoffBanner(snapshot) {
        if (document.getElementById("sway-bof-proposal-handoff-banner")) return;
        const main = document.querySelector("main.admin-main") || document.body;
        if (!main) return;

        const banner = el("section", "", {
            margin: "16px auto",
            maxWidth: "1240px",
            padding: "18px 22px",
            background: "#FFFFFF",
            border: "1px solid #0152F4",
            borderRadius: "10px",
            color: "#0F172A",
            fontFamily: '"Plus Jakarta Sans", sans-serif'
        });
        banner.id = "sway-bof-proposal-handoff-banner";
        banner.setAttribute("role", "region");
        banner.setAttribute("aria-label", "Business Opportunity Finder proposal handoff");

        const headerRow = el("div", "", {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
            marginBottom: "10px"
        });
        headerRow.append(el("strong", "Draft Proposal from BOF: " + (snapshot.business_name || snapshot.assessment_id), {
            color: "#002096",
            fontSize: "1rem"
        }));

        const actions = el("div", "", { display: "flex", gap: "8px", flexWrap: "wrap" });
        const copyBtn = el("button", "Copy snapshot brief for proposal", {
            padding: "7px 12px",
            borderRadius: "7px",
            border: "1px solid #0152F4",
            background: "#0152F4",
            color: "#FFFFFF",
            fontWeight: "600",
            cursor: "pointer"
        });
        copyBtn.type = "button";
        copyBtn.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(buildProposalBriefText(snapshot));
                copyBtn.textContent = "Snapshot copied";
                setTimeout(() => { copyBtn.textContent = "Copy snapshot brief for proposal"; }, 2000);
            } catch {
                copyBtn.textContent = "Copy unavailable";
            }
        });

        const backLink = el("a", "Return to BOF dossier", {
            padding: "7px 12px",
            borderRadius: "7px",
            border: "1px solid #B8C6DF",
            background: "#FFFFFF",
            color: "#002096",
            fontWeight: "600",
            textDecoration: "none"
        });
        backLink.href = "business-assessments.html";

        const dismissBtn = el("button", "Dismiss", {
            padding: "7px 10px",
            borderRadius: "7px",
            border: "1px solid transparent",
            background: "transparent",
            color: "#475569",
            cursor: "pointer"
        });
        dismissBtn.type = "button";
        dismissBtn.addEventListener("click", () => {
            try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
            banner.remove();
        });

        actions.append(copyBtn, backLink, dismissBtn);
        headerRow.append(actions);
        banner.append(headerRow);

        const svcNames = (snapshot.recommended_services || []).map((s) => s.title + (s.investment ? " (" + s.investment + ")" : "")).join(", ");
        banner.append(el("p",
            "Immutable assessment snapshot ready (Ref: " + snapshot.assessment_id + "). " +
            (svcNames ? "Recommended catalogue items: " + svcNames + "." : "Open Sales & Billing -> Proposals & Quotes to attach these findings."),
            { margin: "0", fontSize: "0.88rem", color: "#475569" }
        ));

        main.prepend(banner);
    }

    function init() {
        // Ensure mobile sidebar navigation also includes a direct BOF Workbench link
        const crmGroup = document.querySelector('[data-nav-group="crm"] .sway-workspace-nav-items');
        if (crmGroup && !document.getElementById("sway-bof-sidebar-link")) {
            const link = el("a", "Business Opportunity Finder", {
                display: "flex",
                alignItems: "center",
                padding: "8px 12px",
                borderRadius: "8px",
                textDecoration: "none",
                color: "inherit",
                fontWeight: "600",
                fontSize: "0.86rem"
            });
            link.id = "sway-bof-sidebar-link";
            link.className = "sway-workspace-nav-button";
            link.href = "business-assessments.html";
            crmGroup.append(link);
        }

        const hash = window.location.hash || "";
        const snapshot = readPendingSnapshot();
        if (snapshot && hash.startsWith("#proposal-from-bof=")) {
            renderHandoffBanner(snapshot);
            // Switch to Proposals & Quotes view if workspace navigation is available
            const quotesBtn = document.querySelector('[data-view="quotes"]');
            if (quotesBtn && typeof quotesBtn.click === "function") {
                setTimeout(() => quotesBtn.click(), 180);
            }
        }
    }

    window.SwayphicsBOFLeadHistory = Object.freeze({
        readPendingSnapshot,
        buildProposalBriefText
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
