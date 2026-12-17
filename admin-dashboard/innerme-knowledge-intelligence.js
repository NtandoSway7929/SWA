(function () {
    "use strict";

    const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
    const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
    const ACCESS_TOKEN_KEY = "swayphics_admin_access_token";
    const PANEL_ID = "sway-ai-knowledge-intelligence-bridge";
    // Keep the UI aligned with the Edge Function's fail-closed privacy gate.
    const KNOWLEDGE_DRAFTING_PROVIDER_ENABLED = false;
    const KNOWLEDGE_DRAFTING_PAUSED_MESSAGE =
        "Knowledge drafting is paused pending provider privacy review. The verified source is saved, but no knowledge draft or live knowledge has been created.";

    function esc(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function token() {
        try {
            return localStorage.getItem(ACCESS_TOKEN_KEY) || "";
        } catch (error) {
            return "";
        }
    }

    async function analyse() {
        const accessToken = token();
        if (!accessToken) {
            throw new Error("Admin session is unavailable. Please sign in again.");
        }

        const response = await fetch(
            SUPABASE_URL + "/rest/v1/rpc/analyze_innerme_knowledge",
            {
                method: "POST",
                headers: {
                    apikey: SUPABASE_PUBLISHABLE_KEY,
                    Authorization: "Bearer " + accessToken,
                    "Content-Type": "application/json"
                },
                body: "{}"
            }
        );

        const data = await response.json().catch(function () {
            return null;
        });

        if (!response.ok) {
            throw new Error(
                data && (data.message || data.error || data.hint)
                    ? String(data.message || data.error || data.hint)
                    : "Knowledge intelligence analysis failed."
            );
        }

        return data;
    }

    function authHeaders() {
        return {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: "Bearer " + token(),
            "Content-Type": "application/json"
        };
    }

    async function loadVerificationQueue() {
        const accessToken = token();
        if (!accessToken) {
            throw new Error("Admin session is unavailable. Please sign in again.");
        }

        const knowledgeResponse = await fetch(
            SUPABASE_URL +
                "/rest/v1/innerme_knowledge?select=id,slug,title,domain,knowledge_type,statement,application,constraints,do_not_use_when,evidence_level,confidence,jurisdiction,priority,source_id,verification_status,verification_method,verification_notes,last_verified_at,review_after,embedding_status,updated_at&status=eq.active&order=updated_at.desc&limit=100",
            {
                method: "GET",
                headers: authHeaders()
            }
        );

        const knowledgeData = await knowledgeResponse.json().catch(function () {
            return null;
        });

        if (!knowledgeResponse.ok) {
            throw new Error(
                knowledgeData && (knowledgeData.message || knowledgeData.error || knowledgeData.hint)
                    ? String(knowledgeData.message || knowledgeData.error || knowledgeData.hint)
                    : "Unable to load InnerMe verification queue."
            );
        }

        const sourceResponse = await fetch(
            SUPABASE_URL +
                "/rest/v1/innerme_knowledge_sources?select=id,name,publisher,source_type,authority_level,status,verification_status,url&status=eq.active&order=authority_level.asc,name.asc&limit=50",
            {
                method: "GET",
                headers: authHeaders()
            }
        );

        const sourceData = await sourceResponse.json().catch(function () {
            return [];
        });

        if (!sourceResponse.ok) {
            throw new Error(
                sourceData && (sourceData.message || sourceData.error || sourceData.hint)
                    ? String(sourceData.message || sourceData.error || sourceData.hint)
                    : "Unable to load InnerMe knowledge sources."
            );
        }

        const sources = new Map();
        (Array.isArray(sourceData) ? sourceData : []).forEach(function (source) {
            sources.set(String(source.id || ""), source);
        });

        return (Array.isArray(knowledgeData) ? knowledgeData : [])
            .filter(function (item) {
                const status = String(item && item.verification_status || "").trim();
                const reviewAfter = item && item.review_after
                    ? new Date(item.review_after).getTime()
                    : NaN;

                return (
                    status !== "verified" ||
                    (Number.isFinite(reviewAfter) && reviewAfter <= Date.now())
                );
            })
            .map(function (item) {
                return Object.assign({}, item, {
                    source_record: sources.get(String(item.source_id || "")) || null
                });
            });
    }

    function verificationMethodFor(source) {
        const type = String(source && source.source_type || "").trim();

        if (type === "primary_authority") {
            return "official_source_confirmation";
        }

        if (type === "established_framework") {
            return "source_recheck";
        }

        if (type === "practitioner") {
            return "practitioner_source_recheck";
        }

        if (type === "internal") {
            return "internal_review";
        }

        return "manual_review";
    }

    function verificationMethodLabel(method) {
        const labels = {
            official_source_confirmation: "Official source confirmation",
            source_recheck: "Source re-check",
            practitioner_source_recheck: "Practitioner source re-check",
            internal_review: "Internal review",
            manual_review: "Manual review"
        };

        return labels[method] || "Manual review";
    }

    function renderVerificationQueue(items) {
        if (!items.length) {
            return '<p class="sway-ai-ki-good">No active InnerMe knowledge records are currently waiting for source verification.</p>';
        }

        return items.map(function (item) {
            const source = item.source_record || {};
            const method = verificationMethodFor(source);
            const sourceUrl = String(source.url || item.verified_source_url || "").trim();
            const safeHttpUrl = /^https?:\/\//i.test(sourceUrl);
            const status = String(item.verification_status || "unverified");

            return (
                '<article class="sway-ai-ki-verification-item">' +
                    '<div class="sway-ai-ki-verification-head">' +
                        '<div>' +
                            '<strong>' + esc(item.title || "Untitled knowledge") + '</strong>' +
                            '<span>' + esc(item.domain || "Unclassified") + ' · ' + esc(item.knowledge_type || "knowledge") + '</span>' +
                        '</div>' +
                        '<em>' + esc(status.replace(/_/g, " ")) + '</em>' +
                    '</div>' +
                    '<p class="sway-ai-ki-verification-statement">' +
                        esc(item.statement || "") +
                    '</p>' +
                    '<div class="sway-ai-ki-verification-source">' +
                        '<strong>' + esc(source.name || "Source record unavailable") + '</strong>' +
                        (
                            source.publisher
                                ? '<span>' + esc(source.publisher) + '</span>'
                                : ""
                        ) +
                        (
                            source.url
                                ? (
                                    safeHttpUrl
                                        ? '<a href="' + esc(sourceUrl) + '" target="_blank" rel="noopener noreferrer">Open source ↗</a>'
                                        : '<span>' + esc(sourceUrl) + '</span>'
                                  )
                                : '<span>No source URL recorded</span>'
                        ) +
                    '</div>' +
                    '<div class="sway-ai-ki-verification-meta">' +
                        '<span>Evidence: ' + esc(item.evidence_level || "unknown") + '</span>' +
                        '<span>Verification method: ' + esc(verificationMethodLabel(method)) + '</span>' +
                        '<span>Excluded from retrieval until verified and indexed</span>' +
                    '</div>' +
                    '<div class="sway-ai-ki-verification-actions">' +
                        '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-verify="' +
                            esc(String(item.id || "")) +
                        '">Verify &amp; re-index</button>' +
                    '</div>' +
                '</article>'
            );
        }).join("");
    }

    async function verifyAndReindex(knowledgeId, items) {
        const id = String(knowledgeId || "").trim();
        if (!id) {
            return;
        }

        const item = (items || []).find(function (entry) {
            return String(entry && entry.id || "") === id;
        });

        if (!item) {
            return;
        }

        const source = item.source_record || {};
        const sourceUrl = String(source.url || item.verified_source_url || "").trim();
        const method = verificationMethodFor(source);

        const confirmed = window.confirm(
            "Confirm that you checked this knowledge record against the listed source and that the statement is supported by that source.\n\n" +
            String(item.title || "InnerMe knowledge")
        );

        if (!confirmed) {
            return;
        }

        const button = document.querySelector(
            '[data-sway-ai-ki-verify="' + CSS.escape(id) + '"]'
        );

        if (button) {
            button.disabled = true;
            button.textContent = "Verifying…";
        }

        try {
            const verificationNotes =
                "Verified by a Swayphics admin against the listed source on " +
                new Date().toISOString().slice(0, 10) +
                ". Source: " +
                (source.name || sourceUrl || "recorded source") +
                ".";

            const verifyResponse = await fetch(
                SUPABASE_URL + "/rest/v1/rpc/verify_innerme_knowledge",
                {
                    method: "POST",
                    headers: authHeaders(),
                    body: JSON.stringify({
                        p_knowledge_id: id,
                        p_verification_method: method,
                        p_verification_notes: verificationNotes,
                        p_verified_source_url: sourceUrl || null
                    })
                }
            );

            const verifyData = await verifyResponse.json().catch(function () {
                return null;
            });

            if (!verifyResponse.ok) {
                throw new Error(
                    verifyData && (verifyData.message || verifyData.error || verifyData.hint)
                        ? String(verifyData.message || verifyData.error || verifyData.hint)
                        : "InnerMe knowledge verification failed."
                );
            }

            if (button) {
                button.textContent = "Indexing…";
            }

            const embedResponse = await fetch(
                SUPABASE_URL + "/functions/v1/swayphics-ai",
                {
                    method: "POST",
                    headers: authHeaders(),
                    body: JSON.stringify({
                        action: "embed_knowledge",
                        knowledge_ids: [id]
                    })
                }
            );

            const embedData = await embedResponse.json().catch(function () {
                return null;
            });

            if (!embedResponse.ok) {
                throw new Error(
                    embedData && (embedData.message || embedData.error || embedData.hint)
                        ? String(embedData.message || embedData.error || embedData.hint)
                        : "The verified InnerMe knowledge could not be re-indexed."
                );
            }

            const statusResponse = await fetch(
                SUPABASE_URL +
                    "/rest/v1/innerme_knowledge?id=eq." +
                    encodeURIComponent(id) +
                    "&select=id,verification_status,embedding_status,embedded_at,review_after&limit=1",
                {
                    method: "GET",
                    headers: authHeaders()
                }
            );

            const statusData = await statusResponse.json().catch(function () {
                return [];
            });

            const row = Array.isArray(statusData) ? statusData[0] : null;

            if (!row || row.verification_status !== "verified") {
                throw new Error("Verification completed, but the record did not return as verified.");
            }

            const retrievalResponse = await fetch(
                SUPABASE_URL + "/functions/v1/swayphics-ai",
                {
                    method: "POST",
                    headers: authHeaders(),
                    body: JSON.stringify({
                        action: "search_knowledge",
                        query:
                            String(item.title || "") +
                            "\n" +
                            String(item.statement || ""),
                        match_threshold: 0,
                        match_count: 20
                    })
                }
            );

            const retrievalData = await retrievalResponse.json().catch(function () {
                return null;
            });

            const retrievalMatches =
                retrievalData && Array.isArray(retrievalData.matches)
                    ? retrievalData.matches
                    : [];

            const retrieved =
                retrievalMatches.some(function (match) {
                    return String(match && match.id || "") === id;
                });

            if (!row.embedded_at || row.embedding_status !== "ready") {
                window.alert(
                    "Source verified. The record is not yet indexed as ready, so InnerMe will continue excluding it from retrieval until indexing completes."
                );
            } else if (!retrieved) {
                window.alert(
                    "Source verified and indexed successfully. The retrieval smoke test did not return this record in its top results, so review retrieval relevance before relying on it."
                );
            } else {
                window.alert(
                    "Source verified, re-indexed and confirmed retrievable by the knowledge search."
                );
            }

            const details = document.getElementById(PANEL_ID);
            if (details) {
                const results = details.querySelector(".sway-ai-ki-verification-results");
                if (results) {
                    const refreshed = await loadVerificationQueue();
                    results.innerHTML = renderVerificationQueue(refreshed);
                    results.dataset.items = JSON.stringify(refreshed.map(function (entry) {
                        return entry.id;
                    }));
                    results.__swayVerificationItems = refreshed;
                }
            }
        } catch (error) {
            if (button) {
                button.disabled = false;
                button.textContent = "Verify & re-index";
            }

            window.alert(
                error.message || "InnerMe source verification failed."
            );
        }
    }

    function render(report) {
        const summary = report && report.summary ? report.summary : {};
        const domains = Array.isArray(report && report.coverage_by_domain)
            ? report.coverage_by_domain
            : [];
        const overlaps = Array.isArray(report && report.semantic_overlaps)
            ? report.semantic_overlaps
            : [];
        const conflicts = Array.isArray(report && report.potential_conflicts)
            ? report.potential_conflicts
            : [];
        const recommendations = Array.isArray(report && report.recommendations)
            ? report.recommendations
            : [];

        const metric = function (label, value) {
            return (
                '<div class="sway-ai-ki-metric">' +
                    '<span>' + esc(label) + '</span>' +
                    '<strong>' + esc(value) + '</strong>' +
                '</div>'
            );
        };

        const domainHtml = domains.length
            ? '<div class="sway-ai-ki-list">' +
                domains.map(function (item) {
                    return (
                        '<div class="sway-ai-ki-row">' +
                            '<span>' + esc(item.domain || "Unclassified") + '</span>' +
                            '<strong>' +
                                esc(String(item.retrievable || 0)) +
                                '/' +
                                esc(String(item.count || 0)) +
                            '</strong>' +
                        '</div>'
                    );
                }).join("") +
              '</div>'
            : '<p class="sway-ai-ki-muted">No domain data yet.</p>';

        const signals = [
            Number(summary.stale_knowledge || 0)
                ? "Stale: " + summary.stale_knowledge
                : "",
            Number(summary.semantic_overlaps || 0)
                ? "Overlap: " + summary.semantic_overlaps
                : "",
            Number(summary.potential_conflicts || 0)
                ? "Potential conflicts: " + summary.potential_conflicts
                : ""
        ].filter(Boolean);

        return (
            '<div class="sway-ai-ki-metrics">' +
                metric("Coverage", String(summary.retrieval_coverage_pct || 0) + "%") +
                metric("Retrievable", String(summary.retrievable_knowledge || 0)) +
                metric("Stale", String(summary.stale_knowledge || 0)) +
                metric("Overlap", String(summary.semantic_overlaps || 0)) +
                metric("Conflicts", String(summary.potential_conflicts || 0)) +
                metric("Feedback", String(summary.feedback_records || 0)) +
            '</div>' +
            '<div class="sway-ai-ki-section">' +
                '<strong>Domain coverage</strong>' +
                '<span>Retrievable / total records</span>' +
                domainHtml +
            '</div>' +
            '<div class="sway-ai-ki-section">' +
                '<strong>Attention signals</strong>' +
                (
                    signals.length
                        ? '<p class="sway-ai-ki-signals">' + esc(signals.join(" · ")) + '</p>'
                        : '<p class="sway-ai-ki-good">No current warnings detected.</p>'
                ) +
            '</div>' +
            (
                recommendations.length
                    ? '<div class="sway-ai-ki-section"><strong>Recommended next moves</strong><ul>' +
                        recommendations.slice(0, 3).map(function (item) {
                            return '<li>' + esc(item) + '</li>';
                        }).join("") +
                      '</ul></div>'
                    : ""
            ) +
            '<small class="sway-ai-ki-foot">' +
                esc(
                    overlaps.length || conflicts.length
                        ? "Similarity flags are advisory and require human review."
                        : "Advisory only. No knowledge or retrieval state was changed."
                ) +
            '</small>'
        );
    }

    async function analyseKnowledgeGaps() {
        const response = await fetch(SUPABASE_URL + "/functions/v1/swayphics-ai", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({ action: "generate_knowledge_gap_candidates" })
        });
        const data = await response.json().catch(function(){ return null; });
        if (!response.ok) {
            throw new Error(
                data && (data.message || data.error || data.hint)
                    ? String(data.message || data.error || data.hint)
                    : "Knowledge-gap analysis failed."
            );
        }
        return data;
    }

    async function loadKnowledgeGapQueue() {
        const response = await fetch(
            SUPABASE_URL + "/rest/v1/innerme_knowledge_gaps?select=id,title,gap_statement,domain,jurisdiction,why_needed,evidence_basis,recommended_evidence_level,recommended_source_type,acquisition_target,example_queries,source_signals,demand_count,priority,confidence,status,reviewed_at,created_at,updated_at&status=in.(candidate,approved)&order=priority.desc,created_at.desc&limit=50",
            { method:"GET", headers:authHeaders() }
        );
        const data = await response.json().catch(function(){ return []; });
        if (!response.ok) {
            throw new Error(
                data && (data.message || data.error || data.hint)
                    ? String(data.message || data.error || data.hint)
                    : "Unable to load the knowledge-gap queue."
            );
        }
        return Array.isArray(data) ? data : [];
    }

    async function loadAcquisitionTasks() {
        const taskResponse = await fetch(
            SUPABASE_URL +
                "/rest/v1/innerme_knowledge_acquisition_tasks?select=id,gap_id,source_id,source_excerpt,acquisition_notes,status,source_verified_at,knowledge_drafted_at,knowledge_draft_id,published_at,created_at,updated_at&status=neq.dismissed&order=created_at.desc&limit=50",
            { method:"GET", headers:authHeaders() }
        );
        const tasks = await taskResponse.json().catch(function(){ return []; });
        if (!taskResponse.ok) {
            throw new Error(tasks && (tasks.message || tasks.error || tasks.hint) ? String(tasks.message || tasks.error || tasks.hint) : "Unable to load acquisition tasks.");
        }

        const gapResponse = await fetch(
            SUPABASE_URL +
                "/rest/v1/innerme_knowledge_gaps?select=id,title,gap_statement,domain,jurisdiction,acquisition_target,recommended_source_type,recommended_evidence_level,priority,status&order=priority.desc&limit=100",
            { method:"GET", headers:authHeaders() }
        );
        const gaps = await gapResponse.json().catch(function(){ return []; });
        if (!gapResponse.ok) {
            throw new Error(gaps && (gaps.message || gaps.error || gaps.hint) ? String(gaps.message || gaps.error || gaps.hint) : "Unable to load approved knowledge gaps.");
        }

        const sourceIds=(Array.isArray(tasks)?tasks:[]).map(function(task){return String(task.source_id || "").trim();}).filter(Boolean);
        let sources=[];
        if(sourceIds.length){
            const sourceResponse=await fetch(
                SUPABASE_URL+"/rest/v1/innerme_knowledge_sources?select=id,name,publisher,source_type,authority_level,jurisdiction,url,licence_status,usage_notes,status,verification_status,last_verified_at,review_after&id=in."+sourceIds.join(","),
                {method:"GET",headers:authHeaders()}
            );
            sources=await sourceResponse.json().catch(function(){return [];});
            if(!sourceResponse.ok){
                throw new Error(sources && (sources.message || sources.error || sources.hint) ? String(sources.message || sources.error || sources.hint) : "Unable to load acquisition sources.");
            }
        }

        const gapMap=new Map((Array.isArray(gaps)?gaps:[]).map(function(gap){return [String(gap.id || ""),gap];}));
        const sourceMap=new Map((Array.isArray(sources)?sources:[]).map(function(source){return [String(source.id || ""),source];}));

        return (Array.isArray(tasks)?tasks:[]).map(function(task){
            return Object.assign({},task,{
                gap:gapMap.get(String(task.gap_id || "")) || null,
                source:sourceMap.get(String(task.source_id || "")) || null
            });
        });
    }

    function renderAcquisitionSourceForm(task) {
        const gap=task.gap || {};
        const source=task.source || {};
        const taskId=String(task.id || "");
        const sourceType=String(source.source_type || gap.recommended_source_type || "practitioner");
        return '<form class="sway-ai-ki-acquisition-form" data-sway-ai-ki-acquisition-form="' + esc(taskId) + '">' +
            '<div class="sway-ai-ki-acquisition-form-grid">' +
                '<label><span>Source name</span><input name="name" required value="' + esc(source.name || "") + '" placeholder="e.g. SARS Small Business..." /></label>' +
                '<label><span>Publisher</span><input name="publisher" required value="' + esc(source.publisher || "") + '" placeholder="Publisher / organisation" /></label>' +
                '<label><span>Source type</span><select name="source_type">' +
                    ["primary_authority","established_framework","academic","practitioner","internal"].map(function(value){
                        return '<option value="' + value + '"' + (sourceType===value ? " selected" : "") + '>' + value.replace(/_/g," ") + '</option>';
                    }).join("") +
                '</select></label>' +
                '<label><span>Authority level</span><select name="authority_level">' +
                    [1,2,3,4,5].map(function(value){return '<option value="'+value+'"'+(Number(source.authority_level || (value===3 ? 3 : 0))===value ? " selected" : "")+'>'+value+'</option>';}).join("") +
                '</select></label>' +
                '<label><span>Jurisdiction</span><input name="jurisdiction" value="' + esc(source.jurisdiction || gap.jurisdiction || "Global") + '" /></label>' +
                '<label><span>Licence status</span><select name="licence_status">' +
                    ["open","permission_required","proprietary","unknown","internal"].map(function(value){
                        return '<option value="' + value + '"' + (String(source.licence_status || "unknown")===value ? " selected" : "") + '>' + value.replace(/_/g," ") + '</option>';
                    }).join("") +
                '</select></label>' +
                '<label class="sway-ai-ki-acquisition-wide"><span>Source URL</span><input name="url" type="url" required value="' + esc(source.url || "") + '" placeholder="https://..." /></label>' +
                '<label class="sway-ai-ki-acquisition-wide"><span>Relevant source excerpt</span><textarea name="source_excerpt" required minlength="50" placeholder="Paste the portion of the verified source that supports the gap.">' + esc(task.source_excerpt || "") + '</textarea></label>' +
                '<label class="sway-ai-ki-acquisition-wide"><span>Usage notes</span><textarea name="usage_notes" placeholder="Scope, access notes, page/section details, licensing notes.">' + esc(source.usage_notes || task.acquisition_notes || "") + '</textarea></label>' +
            '</div>' +
            '<div class="sway-ai-ki-gap-actions"><button type="submit" class="sway-ai-knowledge-test-button">' + (KNOWLEDGE_DRAFTING_PROVIDER_ENABLED ? "Save source, verify &amp; draft" : "Save source &amp; verify") + '</button></div>' +
        '</form>';
    }

    function renderAcquisitionQueue(items) {
        if(!items.length) {
            return '<p class="sway-ai-ki-muted">No acquisition tasks yet. Approve a knowledge gap to create one automatically.</p>';
        }

        return items.map(function(task){
            const gap=task.gap || {};
            const source=task.source || {};
            const status=String(task.status || "open");
            const taskId=String(task.id || "");

            let body="";
            if(status==="open" || status==="source_identified") {
                body=renderAcquisitionSourceForm(task);
            } else if(status==="source_verified") {
                body = KNOWLEDGE_DRAFTING_PROVIDER_ENABLED
                    ? '<p class="sway-ai-ki-good">Source verified. Generate the draft knowledge record from the supplied source excerpt.</p>' +
                        '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-acq-draft="'+esc(taskId)+'">Generate knowledge draft</button>'
                    : '<p class="sway-ai-ki-good">Source verified and saved. '+esc(KNOWLEDGE_DRAFTING_PAUSED_MESSAGE)+'</p>';
            } else if(status==="knowledge_drafted") {
                body='<div class="sway-ai-ki-acquisition-draft" data-sway-ai-ki-acq-draft-view="'+esc(taskId)+'"><p class="sway-ai-ki-muted">Knowledge draft is ready. It must be verified against the source and successfully indexed before publication.</p>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-acq-publish="'+esc(taskId)+'">Verify, index &amp; publish</button></div>';
            } else if(status==="published") {
                body='<p class="sway-ai-ki-good">Published into active InnerMe knowledge and eligible for retrieval.</p>';
            }

            return '<article class="sway-ai-ki-acquisition-item">' +
                '<div class="sway-ai-ki-acquisition-head"><div><strong>'+esc(gap.title || "Knowledge acquisition task")+'</strong><span>'+esc(gap.domain || "Unclassified")+(gap.jurisdiction ? " · "+esc(gap.jurisdiction) : "")+'</span></div><em>'+esc(status.replace(/_/g," "))+'</em></div>' +
                '<p class="sway-ai-ki-gap-statement">'+esc(gap.gap_statement || "")+'</p>' +
                '<div class="sway-ai-ki-acquisition-meta"><span>Priority: P'+esc(gap.priority || 50)+'</span><span>Target: '+esc(gap.acquisition_target || "Verified source")+'</span>'+(source.name ? '<span>Source: '+esc(source.name)+'</span>' : "")+'</div>' +
                body +
            '</article>';
        }).join("");
    }

    async function saveAcquisitionSource(taskId, form) {
        const id=String(taskId || "").trim();
        if(!id || !form) return;

        const button=form.querySelector("button[type=submit]");
        const data=new FormData(form);
        const name=String(data.get("name") || "").trim();
        const publisher=String(data.get("publisher") || "").trim();
        const sourceType=String(data.get("source_type") || "practitioner").trim();
        const authorityLevel=Math.max(1,Math.min(5,Number(data.get("authority_level") || 3)));
        const jurisdiction=String(data.get("jurisdiction") || "Global").trim();
        const licenceStatus=String(data.get("licence_status") || "unknown").trim();
        const url=String(data.get("url") || "").trim();
        const excerpt=String(data.get("source_excerpt") || "").trim();
        const usageNotes=String(data.get("usage_notes") || "").trim();

        if(excerpt.length<50){
            window.alert("The relevant source excerpt must contain at least 50 characters.");
            return;
        }
        if(!/^https?:\/\//i.test(url)){
            window.alert("Use a valid HTTP or HTTPS source URL.");
            return;
        }

        if(button){button.disabled=true;button.textContent="Verifying source…";}

        try{
            const sourceSlug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70)+"-"+id.slice(0,8);
            const sourceResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_knowledge_sources",{
                method:"POST",
                headers:Object.assign({},authHeaders(),{"Prefer":"return=representation"}),
                body:JSON.stringify({
                    slug:sourceSlug,
                    name:name,
                    publisher:publisher,
                    source_type:sourceType,
                    authority_level:authorityLevel,
                    jurisdiction:jurisdiction || null,
                    url:url,
                    licence_status:licenceStatus,
                    usage_notes:usageNotes || null,
                    tags:[],
                    status:"active",
                    verification_status:"unverified"
                })
            });
            const sourceData=await sourceResponse.json().catch(function(){return [];});
            if(!sourceResponse.ok || !Array.isArray(sourceData) || !sourceData[0]){
                throw new Error(sourceData && (sourceData.message || sourceData.error || sourceData.hint) ? String(sourceData.message || sourceData.error || sourceData.hint) : "The acquisition source could not be saved.");
            }
            const sourceRow=sourceData[0];

            const taskResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_knowledge_acquisition_tasks?id=eq."+encodeURIComponent(id),{
                method:"PATCH",
                headers:Object.assign({},authHeaders(),{"Prefer":"return=representation"}),
                body:JSON.stringify({
                    source_id:sourceRow.id,
                    source_excerpt:excerpt,
                    acquisition_notes:usageNotes || null,
                    status:"source_identified",
                    updated_at:new Date().toISOString()
                })
            });
            const taskData=await taskResponse.json().catch(function(){return [];});
            if(!taskResponse.ok){
                throw new Error(taskData && (taskData.message || taskData.error || taskData.hint) ? String(taskData.message || taskData.error || taskData.hint) : "The acquisition task could not be updated.");
            }

            if(button){button.textContent="Verifying source…";}
            const verifyResponse=await fetch(SUPABASE_URL+"/rest/v1/rpc/verify_innerme_acquisition_source",{
                method:"POST",
                headers:authHeaders(),
                body:JSON.stringify({
                    p_task_id:id,
                    p_verification_notes:"Source reviewed by a Swayphics admin against the supplied source URL and excerpt on "+new Date().toISOString().slice(0,10)+"."
                })
            });
            const verifyData=await verifyResponse.json().catch(function(){return null;});
            if(!verifyResponse.ok){
                throw new Error(verifyData && (verifyData.message || verifyData.error || verifyData.hint) ? String(verifyData.message || verifyData.error || verifyData.hint) : "Source verification failed.");
            }

            if(KNOWLEDGE_DRAFTING_PROVIDER_ENABLED){
                if(button){button.textContent="Drafting knowledge…";}
                const draftResponse=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                    method:"POST",
                    headers:authHeaders(),
                    body:JSON.stringify({action:"generate_knowledge_draft",acquisition_task_id:id,source_excerpt:excerpt})
                });
                const draftData=await draftResponse.json().catch(function(){return null;});
                if(!draftResponse.ok){
                    throw new Error(draftData && (draftData.message || draftData.error || draftData.hint) ? String(draftData.message || draftData.error || draftData.hint) : "Knowledge draft generation failed.");
                }
                window.alert("Source verified and a draft knowledge record was created. Verify, index and publish it from the acquisition task.");
            } else {
                window.alert("Source verified. " + KNOWLEDGE_DRAFTING_PAUSED_MESSAGE);
            }
            const container=form.closest(".sway-ai-ki-gaps-results");
            if(container){
                const items=await loadAcquisitionTasks();
                container.innerHTML=renderAcquisitionQueue(items);
                container.__swayAcquisitionItems=items;
            }
        }catch(error){
            window.alert(error.message || "Knowledge acquisition failed.");
            if(button){button.disabled=false;button.textContent=KNOWLEDGE_DRAFTING_PROVIDER_ENABLED ? "Save source, verify & draft" : "Save source & verify";}
        }
    }

    async function generateAcquisitionDraft(taskId,container) {
        const id=String(taskId || "").trim();
        if(!id) return;
        if(!KNOWLEDGE_DRAFTING_PROVIDER_ENABLED){
            window.alert(KNOWLEDGE_DRAFTING_PAUSED_MESSAGE);
            return;
        }
        const button=document.querySelector('[data-sway-ai-ki-acq-draft="'+CSS.escape(id)+'"]');
        if(button){button.disabled=true;button.textContent="Drafting…";}
        try{
            const items=Array.isArray(container.__swayAcquisitionItems) ? container.__swayAcquisitionItems : [];
            const task=items.find(function(entry){return String(entry.id || "")===id;});
            if(!task) throw new Error("The acquisition task could not be loaded.");
            const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                method:"POST",
                headers:authHeaders(),
                body:JSON.stringify({action:"generate_knowledge_draft",acquisition_task_id:id,source_excerpt:task.source_excerpt || ""})
            });
            const data=await response.json().catch(function(){return null;});
            if(!response.ok) throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Knowledge draft generation failed.");
            const nextItems=await loadAcquisitionTasks();
            container.innerHTML=renderAcquisitionQueue(nextItems);
            container.__swayAcquisitionItems=nextItems;
        }catch(error){
            window.alert(error.message || "Knowledge draft generation failed.");
            if(button){button.disabled=false;button.textContent="Generate knowledge draft";}
        }
    }

    async function verifyIndexAndPublish(taskId,container) {
        const id=String(taskId || "").trim();
        if(!id) return;
        if(!window.confirm("Confirm that you reviewed the generated knowledge draft against the verified source excerpt. InnerMe will then verify it, index it, and publish it to active retrieval.")) return;

        const items=Array.isArray(container.__swayAcquisitionItems) ? container.__swayAcquisitionItems : [];
        const task=items.find(function(entry){return String(entry.id || "")===id;});
        if(!task || !task.knowledge_draft_id) {
            window.alert("The knowledge draft could not be identified.");
            return;
        }

        const button=document.querySelector('[data-sway-ai-ki-acq-publish="'+CSS.escape(id)+'"]');
        if(button){button.disabled=true;button.textContent="Verifying…";}

        try{
            const verifyResponse=await fetch(SUPABASE_URL+"/rest/v1/rpc/verify_innerme_knowledge",{
                method:"POST",
                headers:authHeaders(),
                body:JSON.stringify({
                    p_knowledge_id:task.knowledge_draft_id,
                    p_verification_method:"acquisition_knowledge_review",
                    p_verification_notes:"Draft reviewed by a Swayphics admin against the verified acquisition source excerpt on "+new Date().toISOString().slice(0,10)+".",
                    p_verified_source_url:(task.source && task.source.url) || null
                })
            });
            const verifyData=await verifyResponse.json().catch(function(){return null;});
            if(!verifyResponse.ok) throw new Error(verifyData && (verifyData.message || verifyData.error || verifyData.hint) ? String(verifyData.message || verifyData.error || verifyData.hint) : "Knowledge verification failed.");

            if(button){button.textContent="Indexing…";}
            const embedResponse=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                method:"POST",
                headers:authHeaders(),
                body:JSON.stringify({action:"embed_knowledge",knowledge_ids:[task.knowledge_draft_id]})
            });
            const embedData=await embedResponse.json().catch(function(){return null;});
            if(!embedResponse.ok) throw new Error(embedData && (embedData.message || embedData.error || embedData.hint) ? String(embedData.message || embedData.error || embedData.hint) : "Knowledge indexing failed.");

            const statusResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_knowledge?id=eq."+encodeURIComponent(task.knowledge_draft_id)+"&select=id,status,verification_status,embedding_status&limit=1",{method:"GET",headers:authHeaders()});
            const statusData=await statusResponse.json().catch(function(){return [];});
            const row=Array.isArray(statusData) ? statusData[0] : null;
            if(!row || row.verification_status!=="verified" || row.embedding_status!=="ready"){
                throw new Error("Knowledge was not fully verified and indexed; publication was blocked.");
            }

            if(button){button.textContent="Publishing…";}
            const publishResponse=await fetch(SUPABASE_URL+"/rest/v1/rpc/publish_innerme_knowledge_draft",{
                method:"POST",
                headers:authHeaders(),
                body:JSON.stringify({p_knowledge_id:task.knowledge_draft_id,p_acquisition_task_id:id})
            });
            const publishData=await publishResponse.json().catch(function(){return null;});
            if(!publishResponse.ok) throw new Error(publishData && (publishData.message || publishData.error || publishData.hint) ? String(publishData.message || publishData.error || publishData.hint) : "Knowledge publication failed.");

            window.alert("Knowledge verified, indexed and published successfully.");
            const nextItems=await loadAcquisitionTasks();
            container.innerHTML=renderAcquisitionQueue(nextItems);
            container.__swayAcquisitionItems=nextItems;
        }catch(error){
            window.alert(error.message || "Knowledge publication failed.");
            if(button){button.disabled=false;button.textContent="Verify, index & publish";}
        }
    }

    function renderKnowledgeGapQueue(items) {
        if (!items.length) {
            return '<p class="sway-ai-ki-good">No active knowledge-acquisition candidates are waiting for review.</p>';
        }
        return items.map(function(item){
            const status=String(item.status || "candidate");
            const examples=Array.isArray(item.example_queries) ? item.example_queries.filter(Boolean).slice(0,4) : [];
            const buttons=status==="candidate"
                ? '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-gap-approve="'+esc(String(item.id || ""))+'">Approve acquisition</button>' +
                  '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-gap-dismiss="'+esc(String(item.id || ""))+'">Dismiss</button>'
                : '<span class="sway-ai-ki-gap-approved-note">Approved for source acquisition. No live knowledge was added.</span>';
            return '<article class="sway-ai-ki-gap-item">' +
                '<div class="sway-ai-ki-gap-head"><div><strong>'+esc(item.title || "Untitled knowledge gap")+'</strong><span>'+esc(item.domain || "Unclassified")+(item.jurisdiction ? " · "+esc(item.jurisdiction) : "")+'</span></div><em>'+esc(status.replace(/_/g," "))+' · P'+esc(item.priority || 50)+'</em></div>' +
                '<p class="sway-ai-ki-gap-statement">'+esc(item.gap_statement || "")+'</p>' +
                '<div class="sway-ai-ki-gap-grid"><div><span>Why needed</span><strong>'+esc(item.why_needed || "Evidence indicates this topic needs better coverage.")+'</strong></div><div><span>Acquisition target</span><strong>'+esc(item.acquisition_target || "Identify a suitable verified source.")+'</strong></div></div>' +
                '<div class="sway-ai-ki-gap-meta"><span>Evidence: '+esc(item.recommended_evidence_level || "unknown")+'</span><span>Source type: '+esc(item.recommended_source_type || "Not specified")+'</span><span>Demand signals: '+esc(item.demand_count || 1)+'</span><span>Confidence: '+esc(item.confidence || "medium")+'</span></div>' +
                (examples.length ? '<div class="sway-ai-ki-gap-examples"><span>Questions this gap should help answer</span>'+examples.map(function(ex){return '<code>'+esc(ex)+'</code>';}).join("")+'</div>' : "") +
                '<div class="sway-ai-ki-gap-actions">'+buttons+'</div></article>';
        }).join("");
    }

    async function reviewKnowledgeGap(gapId,decision,resultsElement) {
        const id=String(gapId || "").trim();
        if(!id || !["approved","dismissed"].includes(decision)) return;
        const label=decision==="approved" ? "Approve this knowledge-acquisition target?" : "Dismiss this knowledge-acquisition target?";
        if(!window.confirm(label)) return;
        const button=document.querySelector('[data-sway-ai-ki-gap-'+decision+'="'+CSS.escape(id)+'"]');
        if(button){ button.disabled=true; button.textContent=decision==="approved" ? "Approving…" : "Dismissing…"; }
        try{
            const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_knowledge_gap",{
                method:"POST",
                headers:authHeaders(),
                body:JSON.stringify({p_gap_id:id,p_decision:decision})
            });
            const data=await response.json().catch(function(){return null;});
            if(!response.ok) throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Knowledge-gap review failed.");
            const items=await loadKnowledgeGapQueue();
            resultsElement.innerHTML=renderKnowledgeGapQueue(items);
            resultsElement.__swayGapItems=items;
        }catch(error){
            if(button){button.disabled=false;button.textContent=decision==="approved" ? "Approve acquisition" : "Dismiss";}
            window.alert(error.message || "Knowledge-gap review failed.");
        }
    }

    function ensurePanel() {
        if (document.getElementById(PANEL_ID)) return;

        const intelligenceMount = document.getElementById("sway-ai-intelligence-mount");
        const morePanel = document.getElementById("sway-ai-more-panel");
        const targetPanel = intelligenceMount || morePanel;
        if (!targetPanel) return;

        const details = document.createElement("details");
        details.id = PANEL_ID;
        details.className = "sway-ai-knowledge-intelligence-panel";
        details.innerHTML =
            '<summary>Knowledge intelligence</summary>' +
            '<div class="sway-ai-ki-controls">' +
                '<span>Checks knowledge coverage, freshness, semantic overlap, possible conflicts and retrieval evidence.</span>' +
                '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-run>Analyse knowledge health</button>' +
            '</div>' +
            '<details class="sway-ai-ki-gaps" data-sway-ai-ki-gaps-panel>' +
                '<summary>Knowledge gaps</summary>' +
                '<div class="sway-ai-ki-gaps-controls">' +
                    '<span>Finds evidence-backed topics InnerMe should acquire next. Proposals stay outside live knowledge until a verified source is acquired.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-gaps-run>Analyse knowledge gaps</button>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-gaps-refresh>Refresh gap queue</button>' +
                '</div>' +
                '<div class="sway-ai-ki-gaps-analysis"><p class="sway-ai-ki-muted">Not analysed yet.</p></div>' +
                '<div class="sway-ai-ki-gaps-results"><p class="sway-ai-ki-muted">Open this section to load acquisition candidates.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-decisions" data-sway-ai-ki-decisions-panel>' +
                '<summary>Decision intelligence</summary>' +
                '<div class="sway-ai-ki-decisions-controls">' +
                    '<span>Ranks the most useful business decisions from current workspace evidence and governed knowledge. Recommendations remain candidates until you approve them.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-decisions-run>Find decisions</button>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-decisions-refresh>Refresh candidates</button>' +
                '</div>' +
                '<div class="sway-ai-ki-decisions-summary"><p class="sway-ai-ki-muted">No decision analysis run yet.</p></div>' +
                '<div class="sway-ai-ki-decisions-results"><p class="sway-ai-ki-muted">Open this section to load decision candidates.</p></div>' +
            '</details>' +

            '<details class="sway-ai-ki-execution" data-sway-ai-ki-execution-panel>' +
                '<summary>Execution intelligence</summary>' +
                '<div class="sway-ai-ki-execution-controls">' +
                    '<span>Turns approved InnerMe decisions into evidence-linked draft execution plans. Plans require explicit approval, and controlled actions require a separate approval and execution gate.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-execution-refresh>Refresh approved decisions</button>' +
                '</div>' +
                '<div class="sway-ai-ki-execution-summary"><p class="sway-ai-ki-muted">No execution plans loaded.</p></div>' +
                '<div class="sway-ai-ki-execution-results"><p class="sway-ai-ki-muted">Open this section to load approved decisions.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-experiments" data-sway-ai-ki-experiments-panel>' +
                '<summary>Experimentation &amp; optimization</summary>' +
                '<div class="sway-ai-ki-experiments-controls">' +
                    '<span>Design, approve and evaluate controlled experiments. InnerMe does not automatically start experiments or change business decisions.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-experiments-refresh>Refresh experiments</button>' +
                '</div>' +
                '<div class="sway-ai-ki-experiments-summary"><p class="sway-ai-ki-muted">No experiments loaded.</p></div>' +
                '<div class="sway-ai-ki-experiments-results"><p class="sway-ai-ki-muted">Open this section to load experiments.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-strategic" data-sway-ai-ki-strategic-panel>' +
                '<summary>Strategic intelligence</summary>' +
                '<div class="sway-ai-ki-strategic-controls">' +
                    '<span>Cross-domain analysis of sales, clients, delivery, operations, communications, finance and InnerMe intelligence. Reviews are advisory drafts until explicitly reviewed.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-strategic-refresh>Generate strategic review</button>' +
                '</div>' +
                '<div class="sway-ai-ki-strategic-summary"><p class="sway-ai-ki-muted">No strategic reviews loaded.</p></div>' +
                '<div class="sway-ai-ki-strategic-results"><p class="sway-ai-ki-muted">Generate or open a strategic review.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-closed-loop" data-sway-ai-ki-closed-loop-panel>' +
                '<summary>Closed-loop learning</summary>' +
                '<div class="sway-ai-ki-closed-loop-controls">' +
                    '<span>Feeds reviewed outcomes and experiment learnings into governed knowledge candidates. Nothing becomes live knowledge automatically; verification and regression review remain required.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-closed-loop-refresh>Refresh learning signals</button>' +
                '</div>' +
                '<div class="sway-ai-ki-closed-loop-summary"><p class="sway-ai-ki-muted">No closed-loop learning signals loaded.</p></div>' +
                '<div class="sway-ai-ki-closed-loop-results"><p class="sway-ai-ki-muted">Open this section to load reviewed outcomes and experiments.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-outcomes" data-sway-ai-ki-outcomes-panel>' +
                '<summary>Outcome intelligence</summary>' +
                '<div class="sway-ai-ki-outcomes-controls">' +
                    '<span>Measures what happened after controlled InnerMe actions. Execution is verified separately from business success, and final outcome judgements require explicit admin review.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-outcomes-refresh>Refresh outcomes</button>' +
                '</div>' +
                '<div class="sway-ai-ki-outcomes-summary"><p class="sway-ai-ki-muted">No outcome reviews loaded.</p></div>' +
                '<div class="sway-ai-ki-outcomes-results"><p class="sway-ai-ki-muted">Open this section to load outcome reviews.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-evaluation" data-sway-ai-ki-evaluation-panel>' +
                '<summary>Evaluation &amp; benchmarking</summary>' +
                '<div class="sway-ai-ki-evaluation-controls">' +
                    '<span>The paired benchmark measures answer quality on 30 fixed cases. Judge calibration separately checks whether both judges reward deliberately correct answers and reject deliberately flawed ones. Calibration is isolated from benchmark scores and uses two batched model requests.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-eval-run>Run paired benchmark</button>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-eval-calibrate>Calibrate judges</button>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-eval-refresh>Refresh results</button>' +
                '</div>' +
                '<div class="sway-ai-ki-evaluation-summary"><p class="sway-ai-ki-muted">No benchmark results loaded.</p></div>' +
                '<div class="sway-ai-ki-evaluation-results"><p class="sway-ai-ki-muted">Open this section to load benchmark results.</p></div>' +
                '<div class="sway-ai-ki-calibration-summary"><p class="sway-ai-ki-muted">Judge calibration has not been run yet.</p></div>' +
                '<div class="sway-ai-ki-calibration-results"><p class="sway-ai-ki-muted">Calibration runs are stored separately from the benchmark baseline.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-acquisition" data-sway-ai-ki-acquisition-panel>' +
                '<summary>Acquisition tasks</summary>' +
                '<div class="sway-ai-ki-acquisition-controls">' +
                    '<span>Turns approved knowledge gaps into source-backed draft records. Every task stays gated by source verification, knowledge verification, indexing and explicit publication.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-acq-refresh>Refresh acquisition tasks</button>' +
                '</div>' +
                '<div class="sway-ai-ki-acquisition-results"><p class="sway-ai-ki-muted">Open this section to load acquisition tasks.</p></div>' +
            '</details>' +
            '<details class="sway-ai-ki-verification" data-sway-ai-ki-verification-panel>' +
                '<summary>Source verification</summary>' +
                '<div class="sway-ai-ki-verification-controls">' +
                    '<span>Applied or unverified knowledge stays out of retrieval until its source is checked and the record is re-indexed.</span>' +
                    '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-verify-refresh>Refresh verification queue</button>' +
                '</div>' +
                '<div class="sway-ai-ki-verification-results">' +
                    '<p class="sway-ai-ki-muted">Open this section to load records waiting for verification.</p>' +
                '</div>' +
            '</details>' +
            '<div class="sway-ai-ki-results">' +
                '<p class="sway-ai-ki-muted">Not analysed yet.</p>' +
            '</div>';

        if (intelligenceMount) {
            intelligenceMount.appendChild(details);
        } else {
            const retrievalTest = morePanel.querySelector(".sway-ai-knowledge-test");
            if (retrievalTest) {
                morePanel.insertBefore(details, retrievalTest);
            } else {
                morePanel.appendChild(details);
            }
        }

        const button = details.querySelector("[data-sway-ai-ki-run]");
        const results = details.querySelector(".sway-ai-ki-results");

        button.addEventListener("click", async function () {
            if (button.disabled) return;

            button.disabled = true;
            button.textContent = "Analysing…";
            results.innerHTML = '<p class="sway-ai-ki-muted">Checking the knowledge base…</p>';

            try {
                const report = await analyse();
                results.innerHTML = render(report);
            } catch (error) {
                results.innerHTML =
                    '<p class="sway-ai-ki-error">' +
                        esc(error.message || "Analysis failed.") +
                    '</p>';
            } finally {
                button.disabled = false;
                button.textContent = "Analyse knowledge health";
            }
        });

        const gapsPanel = details.querySelector("[data-sway-ai-ki-gaps-panel]");
        const gapsAnalysis = details.querySelector(".sway-ai-ki-gaps-analysis");
        const gapsResults = details.querySelector(".sway-ai-ki-gaps-results");
        const gapsRun = details.querySelector("[data-sway-ai-ki-gaps-run]");
        const gapsRefresh = details.querySelector("[data-sway-ai-ki-gaps-refresh]");

        async function refreshKnowledgeGapQueue() {
            gapsResults.innerHTML='<p class="sway-ai-ki-muted">Loading knowledge-acquisition candidates…</p>';
            try {
                const items=await loadKnowledgeGapQueue();
                gapsResults.innerHTML=renderKnowledgeGapQueue(items);
                gapsResults.__swayGapItems=items;
            } catch(error) {
                gapsResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message || "Knowledge-gap queue failed to load.")+'</p>';
                gapsResults.__swayGapItems=[];
            }
        }

        if(gapsPanel){
            gapsPanel.addEventListener("toggle",function(){
                if(gapsPanel.open) refreshKnowledgeGapQueue();
            });
        }

        if(gapsRun){
            gapsRun.addEventListener("click",async function(event){
                event.preventDefault();
                event.stopPropagation();
                if(gapsRun.disabled) return;
                gapsRun.disabled=true;
                gapsRun.textContent="Analysing…";
                gapsAnalysis.innerHTML='<p class="sway-ai-ki-muted">Checking corrections, weak retrievals and current coverage…</p>';
                try{
                    const report=await analyseKnowledgeGaps();
                    const signals=report && report.signals ? report.signals : {};
                    const status=String(report && report.status || "unknown");
                    gapsAnalysis.innerHTML='<div class="sway-ai-ki-gap-summary">' +
                        '<div><span>Engine status</span><strong>'+esc(status.replace(/_/g," "))+'</strong></div>' +
                        '<div><span>Corrections</span><strong>'+esc(signals.corrections || 0)+'</strong></div>' +
                        '<div><span>Weak retrievals</span><strong>'+esc(signals.weak_retrievals || 0)+'</strong></div>' +
                        '<div><span>Actionable evidence</span><strong>'+esc(signals.actionable_evidence_records || 0)+'</strong></div>' +
                    '</div><p class="'+(status==="insufficient_evidence" ? "sway-ai-ki-muted" : "sway-ai-ki-good")+'">'+
                        esc(report.message || (report.new_candidates ? String(report.new_candidates)+" new acquisition target"+(report.new_candidates===1 ? "" : "s")+" generated." : "No new acquisition targets were generated."))+
                    '</p>';
                    await refreshKnowledgeGapQueue();
                }catch(error){
                    gapsAnalysis.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message || "Knowledge-gap analysis failed.")+'</p>';
                }finally{
                    gapsRun.disabled=false;
                    gapsRun.textContent="Analyse knowledge gaps";
                }
            });
        }

        if(gapsRefresh){
            gapsRefresh.addEventListener("click",function(event){
                event.preventDefault();
                event.stopPropagation();
                refreshKnowledgeGapQueue();
            });
        }

        gapsResults.addEventListener("click",function(event){
            const approveTarget=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-gap-approve]") : null;
            const dismissTarget=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-gap-dismiss]") : null;
            const target=approveTarget || dismissTarget;
            if(!target) return;
            event.preventDefault();
            event.stopPropagation();
            reviewKnowledgeGap(
                target.dataset.swayAiKiGapApprove || target.dataset.swayAiKiGapDismiss || "",
                approveTarget ? "approved" : "dismissed",
                gapsResults
            );
        });

        const decisionsPanel=details.querySelector("[data-sway-ai-ki-decisions-panel]");
        const decisionsRun=details.querySelector("[data-sway-ai-ki-decisions-run]");
        const decisionsRefresh=details.querySelector("[data-sway-ai-ki-decisions-refresh]");
        const decisionsSummary=details.querySelector(".sway-ai-ki-decisions-summary");
        const decisionsResults=details.querySelector(".sway-ai-ki-decisions-results");

        async function loadDecisionCandidates() {
            const response=await fetch(
                SUPABASE_URL+"/rest/v1/innerme_decision_candidates?select=id,title,decision,context,rationale,evidence,expected_impact,effort,urgency,confidence,recommended_next_action,priority,status,source_conversation_id,created_at,updated_at&status=eq.candidate&order=priority.desc,created_at.desc&limit=30",
                {method:"GET",headers:authHeaders()}
            );
            const data=await response.json().catch(function(){return [];});
            if(!response.ok){
                throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Unable to load decision candidates.");
            }
            return Array.isArray(data)?data:[];
        }

        function renderDecisionCandidates(items) {
            if(!items.length){
                return '<p class="sway-ai-ki-muted">No decision candidates are waiting for review.</p>';
            }
            return items.map(function(item){
                const evidence=Array.isArray(item.evidence)?item.evidence:[];
                const evidenceHtml=evidence.slice(0,6).map(function(ref){
                    return '<span>'+esc(ref.type||"record")+' · '+esc(ref.id||"")+' · '+esc(ref.why||"")+'</span>';
                }).join("");
                return '<article class="sway-ai-ki-decision-item">' +
                    '<div class="sway-ai-ki-decision-head"><div><strong>'+esc(item.title||"Decision candidate")+'</strong><span>'+esc(item.urgency||"normal")+' · P'+esc(item.priority||50)+' · '+esc(item.confidence||"medium")+'</span></div><em>'+esc(item.status||"candidate")+'</em></div>' +
                    '<p class="sway-ai-ki-decision-main">'+esc(item.decision||"")+'</p>' +
                    '<div class="sway-ai-ki-decision-grid"><div><span>Context</span><strong>'+esc(item.context||"Current workspace evidence supports review of this decision.")+'</strong></div><div><span>Rationale</span><strong>'+esc(item.rationale||"")+'</strong></div><div><span>Expected impact</span><strong>'+esc(item.expected_impact||"Not specified")+'</strong></div><div><span>Next action</span><strong>'+esc(item.recommended_next_action||"Review the evidence and decide.")+'</strong></div></div>' +
                    '<div class="sway-ai-ki-decision-meta"><span>Effort: '+esc(item.effort||"medium")+'</span><span>Urgency: '+esc(item.urgency||"normal")+'</span><span>Confidence: '+esc(item.confidence||"medium")+'</span></div>' +
                    (evidenceHtml ? '<div class="sway-ai-ki-decision-evidence"><span>Evidence</span>'+evidenceHtml+'</div>' : "") +
                    '<div class="sway-ai-ki-gap-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-decision-approve="'+esc(String(item.id||""))+'">Approve decision</button><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-decision-dismiss="'+esc(String(item.id||""))+'">Dismiss</button></div>' +
                '</article>';
            }).join("");
        }

        async function refreshDecisionCandidates() {
            decisionsResults.innerHTML='<p class="sway-ai-ki-muted">Loading decision candidates…</p>';
            try{
                const items=await loadDecisionCandidates();
                decisionsResults.innerHTML=renderDecisionCandidates(items);
                decisionsResults.__swayDecisionItems=items;
            }catch(error){
                decisionsResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Decision candidates failed to load.")+'</p>';
                decisionsResults.__swayDecisionItems=[];
            }
        }

        if(decisionsPanel){
            decisionsPanel.addEventListener("toggle",function(){
                if(decisionsPanel.open) refreshDecisionCandidates();
            });
        }

        if(decisionsRefresh){
            decisionsRefresh.addEventListener("click",function(event){
                event.preventDefault(); event.stopPropagation();
                refreshDecisionCandidates();
            });
        }

        if(decisionsRun){
            decisionsRun.addEventListener("click",async function(event){
                event.preventDefault(); event.stopPropagation();
                if(decisionsRun.disabled) return;
                decisionsRun.disabled=true;
                decisionsRun.textContent="Analysing…";
                decisionsSummary.innerHTML='<p class="sway-ai-ki-muted">Combining current workspace evidence with verified knowledge…</p>';
                try{
                    const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                        method:"POST",headers:authHeaders(),
                        body:JSON.stringify({action:"decision_intelligence",message:"What are the most important business decisions Swayphics should consider right now?"})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Decision analysis failed.");
                    decisionsSummary.innerHTML='<div class="sway-ai-ki-decision-summary-grid"><div><span>New candidates</span><strong>'+esc(data.new_candidates||0)+'</strong></div><div><span>Provider</span><strong>'+esc(data.provider_model||"unknown")+'</strong></div><div><span>Approval</span><strong>Required</strong></div><div><span>Live decisions changed</span><strong>No</strong></div></div>';
                    await refreshDecisionCandidates();
                }catch(error){
                    decisionsSummary.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Decision analysis failed.")+'</p>';
                }finally{
                    decisionsRun.disabled=false;
                    decisionsRun.textContent="Find decisions";
                }
            });
        }

        decisionsResults.addEventListener("click",async function(event){
            const approve=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-decision-approve]") : null;
            const dismiss=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-decision-dismiss]") : null;
            const target=approve||dismiss;
            if(!target) return;
            event.preventDefault(); event.stopPropagation();

            const id=target.dataset.swayAiKiDecisionApprove || target.dataset.swayAiKiDecisionDismiss || "";
            const decision=approve ? "approved" : "dismissed";
            if(!id || !window.confirm(approve ? "Approve this decision into InnerMe's active business brain?" : "Dismiss this decision candidate?")) return;

            target.disabled=true;
            target.textContent=approve ? "Approving…" : "Dismissing…";
            try{
                const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_decision_candidate",{
                    method:"POST",
                    headers:authHeaders(),
                    body:JSON.stringify({p_candidate_id:id,p_decision:decision})
                });
                const data=await response.json().catch(function(){return null;});
                if(!response.ok) throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Decision review failed.");
                await refreshDecisionCandidates();
                await refreshExecutionPlans(false);
                window.alert(approve ? "Decision approved and added to InnerMe's active business brain." : "Decision candidate dismissed.");
            }catch(error){
                target.disabled=false;
                target.textContent=approve ? "Approve decision" : "Dismiss";
                window.alert(error.message||"Decision review failed.");
            }
        });


        const executionPanel=details.querySelector("[data-sway-ai-ki-execution-panel]");
        const executionRefresh=details.querySelector("[data-sway-ai-ki-execution-refresh]");
        const executionSummary=details.querySelector(".sway-ai-ki-execution-summary");
        const executionResults=details.querySelector(".sway-ai-ki-execution-results");

        async function loadExecutionPlans() {
            const decisionsResponse=await fetch(
                SUPABASE_URL+
                    "/rest/v1/innerme_decisions?select=id,title,decision,context,rationale,evidence,expected_impact,effort,urgency,confidence,recommended_next_action,priority,status,source_conversation_id,created_at,updated_at&status=eq.active&order=priority.desc,created_at.desc&limit=30",
                {method:"GET",headers:authHeaders()}
            );
            const decisions=await decisionsResponse.json().catch(function(){return [];});
            if(!decisionsResponse.ok){
                throw new Error(
                    decisions && (decisions.message || decisions.error || decisions.hint)
                        ? String(decisions.message || decisions.error || decisions.hint)
                        : "Unable to load active InnerMe decisions."
                );
            }

            const plansResponse=await fetch(
                SUPABASE_URL+
                    "/rest/v1/innerme_execution_plans?select=id,plan_key,decision_id,title,objective,rationale,evidence,success_metric,completion_criteria,expected_outcome,duration_days,target_date,effort,urgency,confidence,risk,status,source_conversation_id,approved_by,approved_at,created_at,updated_at&order=created_at.desc&limit=50",
                {method:"GET",headers:authHeaders()}
            );
            const plans=await plansResponse.json().catch(function(){return [];});
            if(!plansResponse.ok){
                throw new Error(
                    plans && (plans.message || plans.error || plans.hint)
                        ? String(plans.message || plans.error || plans.hint)
                        : "Unable to load InnerMe execution plans."
                );
            }

            const allPlans=Array.isArray(plans)?plans:[];
            const planIds=allPlans.map(function(item){return String(item && item.id || "").trim();}).filter(Boolean);
            let steps=[];
            let stepEventsByStep=new Map();
            let runControllerAvailable=true;
            let runControllerWarning=null;

            if(planIds.length){
                const controllerStepFields="id,plan_id,step_order,title,action,purpose,owner_role,due_offset_days,depends_on_step_order,success_signal,verification_method,risk_level,status,linked_task_id,notes,attempt_count,started_at,checkpoint,checkpointed_at,completion_evidence,completed_at,completed_by,blocked_reason,last_error_code,created_at,updated_at";
                const stepsUrl=SUPABASE_URL+"/rest/v1/innerme_execution_steps?select="+controllerStepFields+"&plan_id=in.("+planIds.join(",")+")&order=step_order.asc&limit=400";
                let stepsResponse=await fetch(stepsUrl,{method:"GET",headers:authHeaders()});
                let stepsData=await stepsResponse.json().catch(function(){return [];});

                if(!stepsResponse.ok){
                    // Older schemas remain readable, but hide controller controls until
                    // the additive run-controller migration is applied successfully.
                    const legacyUrl=SUPABASE_URL+"/rest/v1/innerme_execution_steps?select=id,plan_id,step_order,title,action,purpose,owner_role,due_offset_days,depends_on_step_order,success_signal,verification_method,risk_level,status,linked_task_id,notes,created_at,updated_at&plan_id=in.("+planIds.join(",")+")&order=step_order.asc&limit=400";
                    stepsResponse=await fetch(legacyUrl,{method:"GET",headers:authHeaders()});
                    stepsData=await stepsResponse.json().catch(function(){return [];});
                    if(!stepsResponse.ok){
                        throw new Error(
                            stepsData && (stepsData.message || stepsData.error || stepsData.hint)
                                ? String(stepsData.message || stepsData.error || stepsData.hint)
                                : "Unable to load execution plan steps."
                        );
                    }
                    runControllerAvailable=false;
                    runControllerWarning="The durable step controller is not available until its database migration is applied.";
                }

                steps=Array.isArray(stepsData)?stepsData:[];

                if(runControllerAvailable){
                    const eventsUrl=SUPABASE_URL+"/rest/v1/innerme_execution_step_events?select=id,plan_id,step_id,event_type,from_status,to_status,attempt_count,note,created_at&plan_id=in.("+planIds.join(",")+")&order=created_at.desc&limit=500";
                    const eventsResponse=await fetch(eventsUrl,{method:"GET",headers:authHeaders()});
                    const eventsData=await eventsResponse.json().catch(function(){return [];});
                    if(!eventsResponse.ok){
                        runControllerAvailable=false;
                        runControllerWarning="The step-event ledger could not be read, so run controls are disabled for safety.";
                    }else{
                        (Array.isArray(eventsData)?eventsData:[]).forEach(function(item){
                            const key=String(item && item.step_id || "");
                            if(!stepEventsByStep.has(key)) stepEventsByStep.set(key,[]);
                            const rows=stepEventsByStep.get(key);
                            if(rows.length<6) rows.push(item);
                        });
                    }
                }
            }

            const stepsByPlan=new Map();
            steps.forEach(function(step){
                const key=String(step.plan_id||"");
                if(!stepsByPlan.has(key)) stepsByPlan.set(key,[]);
                stepsByPlan.get(key).push(step);
            });

            let actionProposals=[];
            if(planIds.length){
                const actionResponse=await fetch(
                    SUPABASE_URL+
                        "/rest/v1/innerme_action_proposals?select=id,proposal_key,plan_id,step_id,action_type,title,purpose,payload,evidence,requires_confirmation,status,approved_at,executed_by,executed_at,execution_result,error_message,created_at,updated_at&plan_id=in.("+planIds.join(",")+")&order=created_at.desc&limit=200",
                    {method:"GET",headers:authHeaders()}
                );
                const actionData=await actionResponse.json().catch(function(){return [];});
                if(!actionResponse.ok){
                    throw new Error(
                        actionData && (actionData.message || actionData.error || actionData.hint)
                            ? String(actionData.message || actionData.error || actionData.hint)
                            : "Unable to load controlled action proposals."
                    );
                }
                actionProposals=Array.isArray(actionData)?actionData:[];
            }

            let policyReviews=[];
            const policyProposalIds=actionProposals
                .map(function(item){return String(item && item.id || "").trim();})
                .filter(function(id){return /^[0-9a-f-]{36}$/i.test(id);});
            if(policyProposalIds.length){
                const policyResponse=await fetch(
                    SUPABASE_URL+
                        "/rest/v1/innerme_action_policy_reviews?select=id,proposal_id,gate_stage,decision,risk_level,checks,blockers,proposal_fingerprint,created_at&proposal_id=in.("+policyProposalIds.join(",")+")&order=created_at.desc,id.desc&limit=500",
                    {method:"GET",headers:authHeaders()}
                );
                const policyData=await policyResponse.json().catch(function(){return [];});
                if(!policyResponse.ok){
                    throw new Error(
                        policyData && (policyData.message || policyData.error || policyData.hint)
                            ? String(policyData.message || policyData.error || policyData.hint)
                            : "Unable to load InnerMe action safety reviews."
                    );
                }
                policyReviews=Array.isArray(policyData)?policyData:[];
            }

            return {
                decisions:Array.isArray(decisions)?decisions:[],
                plans:allPlans,
                stepsByPlan:stepsByPlan,
                stepEventsByStep:stepEventsByStep,
                runControllerAvailable:runControllerAvailable,
                runControllerWarning:runControllerWarning,
                actionProposals:actionProposals,
                policyReviews:policyReviews
            };
        }

        function renderExecutionPlans(data){
            const decisions=Array.isArray(data && data.decisions)?data.decisions:[];
            const plans=Array.isArray(data && data.plans)?data.plans:[];
            const stepsByPlan=data && data.stepsByPlan instanceof Map ? data.stepsByPlan : new Map();

            if(!decisions.length){
                return '<p class="sway-ai-ki-muted">No active InnerMe decisions are available. Approve a decision candidate first.</p>';
            }

            return decisions.map(function(decision){
                const plan=plans.find(function(item){
                    return String(item && item.decision_id || "")===String(decision.id||"") &&
                        ["draft","approved","active"].includes(String(item && item.status || ""));
                }) || null;

                const steps=plan ? (stepsByPlan.get(String(plan.id||"")) || []) : [];
                const status=plan ? String(plan.status||"draft") : "not planned";
                const statusClass=status==="approved" ? "approved" : status==="active" ? "active" : status==="draft" ? "draft" : "none";

                let planHtml="";
                if(!plan){
                    planHtml='<div class="sway-ai-ki-execution-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-execution-build="'+esc(String(decision.id||""))+'">Build execution plan</button></div>';
                }else{
                    const criteria=Array.isArray(plan.completion_criteria)?plan.completion_criteria:[];
                    const evidence=Array.isArray(plan.evidence)?plan.evidence:[];
                    const stepEventsByStep=data && data.stepEventsByStep instanceof Map ? data.stepEventsByStep : new Map();
                    const controllerAvailable=data && data.runControllerAvailable===true;
                    const stepTransitionButton=function(step,transition,label){
                        return '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-step-transition="'+esc(transition)+'" data-sway-ai-ki-step-id="'+esc(String(step.id||""))+'">'+esc(label)+'</button>';
                    };
                    const stepsHtml=steps.map(function(step){
                        const stepId=String(step.id||"");
                        const stepStatus=String(step.status||"planned");
                        const checkpoint=step.checkpoint && typeof step.checkpoint==="object" ? step.checkpoint : {};
                        const completion=step.completion_evidence && typeof step.completion_evidence==="object" ? step.completion_evidence : {};
                        const events=stepEventsByStep.get(stepId)||[];
                        let stepControls="";
                        if(controllerAvailable){
                            if(stepStatus==="approved"){
                                stepControls=stepTransitionButton(step,"start","Start step");
                            }else if(stepStatus==="in_progress"){
                                stepControls=stepTransitionButton(step,"checkpoint","Save checkpoint")+
                                    stepTransitionButton(step,"complete","Mark verified complete")+
                                    stepTransitionButton(step,"block","Block step");
                            }else if(stepStatus==="blocked"){
                                stepControls=stepTransitionButton(step,"resume","Resume step");
                            }
                        }
                        const eventHistory=events.length
                            ? '<div class="sway-ai-ki-execution-step-detail"><span>Run history</span><div class="sway-ai-ki-execution-step-history">'+events.slice(0,5).map(function(entry){
                                return '<div><strong>'+esc(String(entry.event_type||"event").replace(/_/g," "))+'</strong><span>'+esc(entry.from_status||"")+' → '+esc(entry.to_status||"")+'</span>'+(entry.note?'<p>'+esc(entry.note)+'</p>':"")+'<small>'+esc(entry.created_at?new Date(entry.created_at).toLocaleString():"")+'</small></div>';
                            }).join("")+'</div></div>'
                            : "";
                        return '<div class="sway-ai-ki-execution-step">' +
                            '<div class="sway-ai-ki-execution-step-head"><strong>'+esc(String(step.step_order||""))+'. '+esc(step.title||"Execution step")+'</strong><span>'+esc(stepStatus.replace(/_/g," "))+'</span></div>' +
                            '<p>'+esc(step.action||"")+'</p>' +
                            '<div class="sway-ai-ki-execution-step-meta"><span>Owner: '+esc(step.owner_role||"Swayphics admin")+'</span><span>Due: '+(step.due_offset_days==null?"Not specified":"Day "+esc(step.due_offset_days))+'</span><span>Risk: '+esc(step.risk_level||"low")+'</span>' +
                            (step.depends_on_step_order ? '<span>After step '+esc(step.depends_on_step_order)+'</span>' : '') +
                            (Number(step.attempt_count||0)>0 ? '<span>Attempts: '+esc(step.attempt_count)+'</span>' : '') +
                            '</div>' +
                            (step.success_signal ? '<div class="sway-ai-ki-execution-step-detail"><span>Success signal</span><strong>'+esc(step.success_signal)+'</strong></div>' : '') +
                            (step.verification_method ? '<div class="sway-ai-ki-execution-step-detail"><span>Verification</span><strong>'+esc(step.verification_method)+'</strong></div>' : '') +
                            (checkpoint.progress_summary ? '<div class="sway-ai-ki-execution-step-detail"><span>Latest checkpoint</span><strong>'+esc(checkpoint.progress_summary)+'</strong></div>' : '') +
                            (step.blocked_reason ? '<div class="sway-ai-ki-execution-action-error"><strong>Blocked:</strong> '+esc(step.blocked_reason)+'</div>' : '') +
                            (completion.verification_note ? '<div class="sway-ai-ki-execution-step-detail"><span>Admin verification</span><strong>'+esc(completion.verification_note)+'</strong>'+(step.completed_at?'<small>Verified '+esc(new Date(step.completed_at).toLocaleString())+'</small>':"")+'</div>' : '') +
                            (stepControls ? '<div class="sway-ai-ki-execution-actions">'+stepControls+'</div>' : '') +
                            eventHistory +
                        '</div>';
                    }).join("");
                    const runControllerWarning=data && data.runControllerWarning ? '<p class="sway-ai-ki-muted">'+esc(data.runControllerWarning)+'</p>' : "";
                    const allStepsMarkedComplete=steps.length>0 && steps.every(function(step){return String(step.status||"")==="completed";});
                    const planCompletionVerificationNote=allStepsMarkedComplete
                        ? '<div class="sway-ai-ki-execution-note">Every step is marked complete. Verify the plan-level success metric and completion criteria separately before claiming the business outcome was achieved.</div>'
                        : "";

                    const criteriaHtml=criteria.length
                        ? '<div class="sway-ai-ki-execution-detail"><span>Completion criteria</span><ul>'+criteria.map(function(item){return '<li>'+esc(item)+'</li>';}).join("")+'</ul></div>'
                        : "";
                    const evidenceHtml=evidence.length
                        ? '<div class="sway-ai-ki-execution-detail"><span>Plan evidence</span><div class="sway-ai-ki-execution-evidence">'+evidence.slice(0,8).map(function(ref){return '<span>'+esc(ref.source||"workspace")+' · '+esc(ref.type||"record")+' · '+esc(ref.id||"")+' · '+esc(ref.why||"")+'</span>';}).join("")+'</div></div>'
                        : "";

                    const planActions=(Array.isArray(data && data.actionProposals)?data.actionProposals:[]).filter(function(item){
                        return String(item && item.plan_id || "")===String(plan.id||"");
                    });

                    const proposalStatusLabel=function(value){
                        return String(value||"proposed").replace(/_/g," ");
                    };

                    const renderActionPayload=function(item){
                        const payload=item && item.payload && typeof item.payload==="object" ? item.payload : {};
                        if(item.action_type==="send_email"){
                            return '<div class="sway-ai-ki-execution-action-payload">' +
                                '<span>Recipient</span><strong>'+esc(payload.contact_type||"contact")+' · '+esc(payload.contact_id||"")+'</strong>' +
                                '<span>Approved email address</span><strong>'+esc(payload.recipient_email||"Recipient snapshot missing")+'</strong>' +
                                '<span>Subject</span><strong>'+esc(payload.subject||"")+'</strong>' +
                                '<span>Message</span><p>'+esc(payload.message||"")+'</p>' +
                            '</div>';
                        }
                        return '<div class="sway-ai-ki-execution-action-payload">' +
                            '<span>Task</span><strong>'+esc(payload.title||item.title||"")+'</strong>' +
                            '<span>Priority</span><strong>'+esc(payload.priority||"medium")+'</strong>' +
                            '<span>Due</span><strong>'+esc(payload.due_offset_days==null?"Not specified":"Day "+payload.due_offset_days)+'</strong>' +
                            (payload.client_id ? '<span>Client</span><strong>'+esc(payload.client_id)+'</strong>' : "") +
                            (payload.project_id ? '<span>Project</span><strong>'+esc(payload.project_id)+'</strong>' : "") +
                            (payload.lead_id ? '<span>Lead</span><strong>'+esc(payload.lead_id)+'</strong>' : "") +
                            '<span>Description</span><p>'+esc(payload.description||"")+'</p>' +
                        '</div>';
                    };

                    const actionsHtml=planActions.length
                        ? '<div class="sway-ai-ki-execution-detail"><span>Controlled actions · safety-gated</span><div class="sway-ai-ki-execution-actions-list">'+
                            planActions.map(function(item){
                                const actionStatus=String(item.status||"proposed");
                                const proposalId=String(item.id||"");
                                const policyReviews=Array.isArray(data && data.policyReviews)?data.policyReviews:[];
                                const latestApprovalGate=policyReviews.find(function(review){
                                    return String(review && review.proposal_id || "")===proposalId &&
                                        String(review && review.gate_stage || "")==="approval";
                                }) || null;
                                const gateDecision=latestApprovalGate ? String(latestApprovalGate.decision||"blocked") : "not_checked";
                                const gateLabel=gateDecision==="ready" ? "Ready" : gateDecision==="blocked" ? "Blocked" : "Not checked";
                                const gateBlockers=latestApprovalGate && Array.isArray(latestApprovalGate.blockers) ? latestApprovalGate.blockers.slice(0,5) : [];
                                const gateHtml='<div class="sway-ai-ki-execution-detail"><span>Safety check: '+esc(gateLabel)+'</span><p>Risk: '+esc(latestApprovalGate && latestApprovalGate.risk_level || (item.action_type==="send_email" ? "high" : "medium"))+(latestApprovalGate && latestApprovalGate.created_at ? ' · Checked '+esc(new Date(latestApprovalGate.created_at).toLocaleString()) : '')+'</p>' +
                                    (gateBlockers.length ? '<ul>'+gateBlockers.map(function(blocker){return '<li>'+esc(blocker)+'</li>';}).join("")+'</ul>' :
                                        gateDecision==="ready" ? '<p>Checks passed. Approval and execution are still separate steps.</p>' : '<p>Run the safety check to see whether this action can proceed.</p>') +
                                '</div>';
                                let actionButtons='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-action-check="'+esc(proposalId)+'">Run safety check</button>';
                                if(actionStatus==="proposed"){
                                    if(gateDecision==="ready"){
                                        actionButtons+='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-action-approve="'+esc(proposalId)+'">Approve action</button>';
                                    }
                                    actionButtons+='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-action-reject="'+esc(proposalId)+'">Reject</button>';
                                }else if(actionStatus==="approved" && gateDecision==="ready"){
                                    actionButtons+='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-action-execute="'+esc(proposalId)+'">Execute action</button>';
                                }
                                return '<article class="sway-ai-ki-execution-action">' +
                                    '<div class="sway-ai-ki-execution-action-head"><div><strong>'+esc(item.title||"Controlled action")+'</strong><span>'+esc(item.action_type||"action")+' · '+esc(proposalStatusLabel(actionStatus))+'</span></div><em>'+esc(proposalStatusLabel(actionStatus))+'</em></div>' +
                                    (item.purpose ? '<p>'+esc(item.purpose)+'</p>' : "") +
                                    gateHtml +
                                    renderActionPayload(item) +
                                    (item.error_message ? '<div class="sway-ai-ki-execution-action-error">'+esc(item.error_message)+'</div>' : "") +
                                    (item.action_type==="send_email" && item.execution_result && item.execution_result.audit && item.execution_result.audit.status==="incomplete"
                                        ? '<div class="sway-ai-ki-execution-action-error">Email sent, but one or more audit records were not confirmed ('+esc((Array.isArray(item.execution_result.audit.missing_records)?item.execution_result.audit.missing_records:[]).join(", "))+'). Do not resend. Reconcile the existing execution log and missing records first.</div>'
                                        : "") +
                                    (item.executed_at ? '<div class="sway-ai-ki-execution-action-result">Executed '+esc(new Date(item.executed_at).toLocaleString())+'</div>' : "") +
                                    '<div class="sway-ai-ki-execution-actions">'+actionButtons+'</div>' +
                                '</article>';
                            }).join("")+
                        '</div>'
                        : (status==="approved" || status==="active"
                            ? '<div class="sway-ai-ki-execution-detail"><span>Controlled actions</span><strong>No action proposals prepared yet. Start an eligible step before preparing its action proposals.</strong></div>'
                            : "");

                    const actionReadyStepExists=steps.some(function(step){
                        if(String(step.status||"")!=="in_progress" || !String(step.success_signal||"").trim() || !String(step.verification_method||"").trim()) return false;
                        if(step.depends_on_step_order==null) return true;
                        const dependency=steps.find(function(candidate){return Number(candidate.step_order)===Number(step.depends_on_step_order);});
                        return Boolean(dependency && String(dependency.status||"")==="completed");
                    });
                    const prepareActionButton=controllerAvailable && (status==="approved" || status==="active") && actionReadyStepExists
                        ? '<div class="sway-ai-ki-execution-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-action-prepare="'+esc(String(plan.id||""))+'">Prepare actions for ready step(s)</button></div>'
                        : "";

                    const reviewActions=status==="draft"
                        ? '<div class="sway-ai-ki-execution-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-execution-approve="'+esc(String(plan.id||""))+'">Approve plan</button><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-execution-cancel="'+esc(String(plan.id||""))+'">Cancel draft</button></div>'
                        : '<div class="sway-ai-ki-execution-note">'+(status==="approved" ? "Approved. Controlled actions still require individual approval and explicit execution." : "Execution plan is active. Each controlled action remains auditable and separately gated.")+'</div>';

                    planHtml=
                        '<div class="sway-ai-ki-execution-plan">' +
                            '<div class="sway-ai-ki-execution-plan-head"><div><strong>'+esc(plan.title||"Execution plan")+'</strong><span>'+esc(status)+'</span></div><em class="sway-ai-ki-execution-badge sway-ai-ki-execution-'+statusClass+'">'+esc(status)+'</em></div>' +
                            '<div class="sway-ai-ki-execution-grid"><div><span>Objective</span><strong>'+esc(plan.objective||"")+'</strong></div><div><span>Success metric</span><strong>'+esc(plan.success_metric||"Not specified")+'</strong></div><div><span>Expected outcome</span><strong>'+esc(plan.expected_outcome||"Not specified")+'</strong></div><div><span>Duration</span><strong>'+esc(plan.duration_days==null?"Not specified":String(plan.duration_days)+" days")+'</strong></div></div>' +
                            (plan.rationale ? '<div class="sway-ai-ki-execution-detail"><span>Rationale</span><strong>'+esc(plan.rationale)+'</strong></div>' : '') +
                            (plan.risk ? '<div class="sway-ai-ki-execution-detail"><span>Risk</span><strong>'+esc(plan.risk)+'</strong></div>' : '') +
                            criteriaHtml +
                            runControllerWarning +
                            planCompletionVerificationNote +
                            '<div class="sway-ai-ki-execution-detail"><span>Steps</span><div class="sway-ai-ki-execution-steps">'+(stepsHtml || '<p class="sway-ai-ki-muted">No steps recorded.</p>')+'</div></div>' +
                            evidenceHtml +
                            actionsHtml +
                            prepareActionButton +
                            reviewActions +
                        '</div>';
                }

                return '<article class="sway-ai-ki-execution-item">' +
                    '<div class="sway-ai-ki-execution-head"><div><strong>'+esc(decision.title||"Active decision")+'</strong><span>'+esc(decision.urgency||"normal")+' · P'+esc(decision.priority||50)+' · '+esc(decision.confidence||"medium")+'</span></div><em>'+esc(status)+'</em></div>' +
                    '<p class="sway-ai-ki-execution-decision">'+esc(decision.decision||"")+'</p>' +
                    '<div class="sway-ai-ki-execution-decision-meta"><span>Next action: '+esc(decision.recommended_next_action||"Review the approved decision.")+'</span><span>Effort: '+esc(decision.effort||"medium")+'</span></div>' +
                    planHtml +
                '</article>';
            }).join("");
        }

        async function refreshExecutionPlans(showLoading=true){
            if(showLoading) executionResults.innerHTML='<p class="sway-ai-ki-muted">Loading active decisions and execution plans…</p>';
            try{
                const data=await loadExecutionPlans();
                const planCount=data.plans.filter(function(item){return ["draft","approved","active"].includes(String(item && item.status||""));}).length;
                const actionCount=data.actionProposals.filter(function(item){return ["proposed","approved","executing"].includes(String(item && item.status||""));}).length;
                executionSummary.innerHTML='<div class="sway-ai-ki-execution-summary-grid"><div><span>Active decisions</span><strong>'+esc(data.decisions.length)+'</strong></div><div><span>Open plans</span><strong>'+esc(planCount)+'</strong></div><div><span>Pending actions</span><strong>'+esc(actionCount)+'</strong></div><div><span>External execution</span><strong>Explicit only</strong></div></div>';
                executionResults.innerHTML=renderExecutionPlans(data);
                executionResults.__swayExecutionData=data;
                return data;
            }catch(error){
                executionSummary.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Execution intelligence failed to load.")+'</p>';
                executionResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Execution intelligence failed to load.")+'</p>';
                executionResults.__swayExecutionData=null;
                return null;
            }
        }

        if(executionPanel){
            executionPanel.addEventListener("toggle",function(){
                if(executionPanel.open) refreshExecutionPlans();
            });
        }

        if(executionRefresh){
            executionRefresh.addEventListener("click",function(event){
                event.preventDefault(); event.stopPropagation();
                refreshExecutionPlans();
            });
        }

        executionResults.addEventListener("click",async function(event){
            const stepTransition=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-step-transition]") : null;
            const build=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-execution-build]") : null;
            const approve=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-execution-approve]") : null;
            const cancel=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-execution-cancel]") : null;
            const prepare=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-action-prepare]") : null;
            const actionCheck=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-action-check]") : null;
            const actionApprove=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-action-approve]") : null;
            const actionReject=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-action-reject]") : null;
            const actionExecute=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-action-execute]") : null;
            const target=stepTransition||build||approve||cancel||prepare||actionCheck||actionApprove||actionReject||actionExecute;
            if(!target) return;
            event.preventDefault(); event.stopPropagation();

            if(stepTransition){
                const stepId=String(stepTransition.dataset.swayAiKiStepId||"").trim();
                const transition=String(stepTransition.dataset.swayAiKiStepTransition||"").trim();
                const runData=executionResults.__swayExecutionData;
                let stepRecord=null;
                if(runData && runData.stepsByPlan instanceof Map){
                    for(const planSteps of runData.stepsByPlan.values()){
                        const match=planSteps.find(function(item){return String(item && item.id || "")===stepId;});
                        if(match){stepRecord=match;break;}
                    }
                }
                if(!stepId || !["start","resume","checkpoint","complete","block"].includes(transition) || !stepRecord){
                    window.alert("InnerMe could not resolve the selected execution step. Refresh the panel and try again.");
                    return;
                }

                let note="";
                let checkpoint={};
                let completionEvidence={};

                if(transition==="start" || transition==="resume"){
                    const promptText=transition==="start"
                        ? "Start this step? This records run state only. It will not create a task or send an email."
                        : "Resume this blocked step? InnerMe will refuse if any related side effect still needs reconciliation.";
                    if(!window.confirm(promptText)) return;
                    note=transition==="start"
                        ? "Administrator started this step after reviewing the approved plan."
                        : "Administrator resumed this step after reviewing the blocking condition.";
                }else if(transition==="checkpoint"){
                    const current=stepRecord.checkpoint && typeof stepRecord.checkpoint==="object"
                        ? String(stepRecord.checkpoint.progress_summary||"")
                        : "";
                    const entered=window.prompt("Record a concise progress checkpoint. Do not paste prompts, model reasoning, secrets, or full conversation history.",current);
                    if(entered===null) return;
                    note=String(entered).trim();
                    if(note.length<10 || note.length>1200){
                        window.alert("Checkpoint summary must contain 10 to 1,200 characters.");
                        return;
                    }
                    checkpoint={
                        phase:"manual_operator_checkpoint",
                        progress_summary:note,
                        verified_artifact_refs:[],
                        unresolved_items:[]
                    };
                }else if(transition==="complete"){
                    const summary=window.prompt("What did you verify against this step's success signal and verification method?");
                    if(summary===null) return;
                    note=String(summary).trim();
                    if(note.length<20 || note.length>1200){
                        window.alert("Verification summary must contain 20 to 1,200 characters.");
                        return;
                    }
                    const reference=window.prompt("Enter a concrete evidence reference, such as a workspace record ID, test result URL, or email/service reference.");
                    if(reference===null) return;
                    const referenceValue=String(reference).trim();
                    if(referenceValue.length<3 || referenceValue.length>240){
                        window.alert("Evidence reference must contain 3 to 240 characters.");
                        return;
                    }
                    if(!window.confirm("Mark this step complete based on the evidence you entered? This does not mark the whole business outcome as achieved.")) return;
                    completionEvidence={
                        verified_by_human:true,
                        verification_method:String(stepRecord.verification_method||""),
                        summary:note,
                        evidence_refs:[{
                            source:"manual_attestation",
                            id:referenceValue,
                            why:note.slice(0,500)
                        }]
                    };
                }else if(transition==="block"){
                    const reason=window.prompt("Why must this step be blocked? Include the issue or missing prerequisite.");
                    if(reason===null) return;
                    note=String(reason).trim();
                    if(note.length<20 || note.length>1200){
                        window.alert("Blocking reason must contain 20 to 1,200 characters.");
                        return;
                    }
                    if(!window.confirm("Block this step? It will require an explicit resume after the issue is reviewed.")) return;
                }

                const originalLabel=stepTransition.textContent;
                stepTransition.disabled=true;
                stepTransition.textContent=transition==="checkpoint" ? "Saving…" :
                    transition==="complete" ? "Verifying…" :
                    transition==="block" ? "Blocking…" :
                    transition==="resume" ? "Resuming…" : "Starting…";
                try{
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/transition_innerme_execution_step",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({
                            p_step_id:stepId,
                            p_transition:transition,
                            p_note:note,
                            p_checkpoint:checkpoint,
                            p_completion_evidence:completionEvidence
                        })
                    });
                    const result=await response.json().catch(function(){return null;});
                    if(!response.ok || !result || result.ok!==true){
                        throw new Error(result && (result.message || result.error || result.hint) ? String(result.message || result.error || result.hint) : "InnerMe could not update this execution step.");
                    }
                    await refreshExecutionPlans(false);
                    if(transition==="complete"){
                        window.alert("Step completion and its verification evidence were recorded. The overall plan outcome still needs its own verification.");
                    }else if(transition==="checkpoint"){
                        window.alert("Progress checkpoint saved. No task or email was created or sent.");
                    }else if(transition==="block"){
                        window.alert("Step blocked and reason recorded.");
                    }else if(transition==="resume"){
                        window.alert("Step resumed. Any unresolved side effect would have blocked this transition.");
                    }else{
                        window.alert("Step started. This only changed run state; it did not perform an external action.");
                    }
                }catch(error){
                    stepTransition.disabled=false;
                    stepTransition.textContent=originalLabel;
                    window.alert(error.message||"Execution-step transition failed.");
                }
                return;
            }

            if(actionCheck){
                const proposalId=String(actionCheck.dataset.swayAiKiActionCheck||"").trim();
                if(!proposalId) return;
                actionCheck.disabled=true;
                actionCheck.textContent="Checking…";
                try{
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/evaluate_innerme_action_policy",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({p_proposal_id:proposalId,p_stage:"approval"})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok){
                        throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "InnerMe safety check failed.");
                    }
                    if(!data || !["ready","blocked"].includes(String(data.decision||""))){
                        throw new Error("InnerMe did not return a valid safety-check result.");
                    }
                    await refreshExecutionPlans();
                    if(data.decision==="ready"){
                        window.alert("Safety check passed. The action may now be reviewed or, if already approved, explicitly executed. No action was performed by this check.");
                    }else{
                        const blockers=Array.isArray(data.blockers)?data.blockers:[];
                        window.alert("Safety check blocked this action."+(blockers.length ? "\n\n"+blockers.join("\n") : ""));
                    }
                }catch(error){
                    actionCheck.disabled=false;
                    actionCheck.textContent="Run safety check";
                    window.alert(error.message||"InnerMe safety check failed.");
                }
                return;
            }

            if(prepare){
                const targetPlanId=String(prepare.dataset.swayAiKiActionPrepare||"").trim();
                if(!targetPlanId || !window.confirm("Prepare controlled action proposals for this approved plan? No action will be executed.")) return;
                prepare.disabled=true;
                prepare.textContent="Preparing…";
                try{
                    const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({action:"propose_execution_actions",plan_id:targetPlanId})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok){
                        throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Controlled action proposal generation failed.");
                    }
                    await refreshExecutionPlans(false);
                    window.alert(String(data.new_proposals||0)+" controlled action proposal(s) prepared. Review each one before approval.");
                }catch(error){
                    prepare.disabled=false;
                    prepare.textContent="Prepare controlled actions";
                    window.alert(error.message||"Controlled action proposal generation failed.");
                }
                return;
            }

            if(actionApprove || actionReject){
                const proposalId=String(
                    (actionApprove && actionApprove.dataset.swayAiKiActionApprove) ||
                    (actionReject && actionReject.dataset.swayAiKiActionReject) ||
                    ""
                ).trim();
                if(!proposalId) return;
                const review=actionApprove ? "approved" : "rejected";
                if(!window.confirm(actionApprove ? "Approve this controlled action proposal? It will still require explicit execution." : "Reject this controlled action proposal?")) return;

                const target=actionApprove||actionReject;
                target.disabled=true;
                target.textContent=actionApprove ? "Approving…" : "Rejecting…";
                try{
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_action_proposal",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({p_proposal_id:proposalId,p_decision:review})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok){
                        throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Controlled action review failed.");
                    }
                    await refreshExecutionPlans();
                }catch(error){
                    target.disabled=false;
                    target.textContent=actionApprove ? "Approve action" : "Reject";
                    window.alert(error.message||"Controlled action review failed.");
                }
                return;
            }

            if(actionExecute){
                const proposalId=String(actionExecute.dataset.swayAiKiActionExecute||"").trim();
                if(!proposalId) return;
                if(!window.confirm("Execute this approved InnerMe action now? This may create a task or send a client-facing email.")) return;
                actionExecute.disabled=true;
                actionExecute.textContent="Executing…";
                try{
                    const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({action:"execute_innerme_action",proposal_id:proposalId})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok){
                        throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Controlled action execution failed.");
                    }
                    await refreshExecutionPlans();
                    if(data.action_type==="send_email" && data.result && data.result.audit && data.result.audit.status==="incomplete"){
                        const missing=Array.isArray(data.result.audit.missing_records)?data.result.audit.missing_records:[];
                        window.alert("The email was sent, but one or more audit records were not confirmed."+(missing.length ? "\\n\\nMissing: "+missing.join(", ") : "")+"\\n\\nDo not resend. Reconcile the existing execution log and missing records first.");
                    }else{
                        window.alert(data.action_type==="send_email" ? "Email sent and all expected audit records were confirmed." : "Approved task action executed and recorded.");
                    }
                }catch(error){
                    actionExecute.disabled=false;
                    actionExecute.textContent="Execute action";
                    window.alert(error.message||"Controlled action execution failed.");
                }
                return;
            }

            if(build){
                const decisionId=String(build.dataset.swayAiKiExecutionBuild||"").trim();
                if(!decisionId || !window.confirm("Build a governed execution plan for this approved decision?")) return;
                build.disabled=true;
                build.textContent="Building…";
                executionSummary.innerHTML='<p class="sway-ai-ki-muted">InnerMe is turning the approved decision into an evidence-linked execution plan…</p>';
                try{
                    const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({action:"generate_execution_plan",decision_id:decisionId})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok){
                        throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Execution plan generation failed.");
                    }
                    await refreshExecutionPlans(false);
                    window.alert(data.created ? "Draft execution plan created. Review it before approving." : "An existing execution plan is already attached to this decision.");
                }catch(error){
                    build.disabled=false;
                    build.textContent="Build execution plan";
                    window.alert(error.message||"Execution plan generation failed.");
                }
                return;
            }

            const planId=String(
                approve?.dataset.swayAiKiExecutionApprove ||
                cancel?.dataset.swayAiKiExecutionCancel ||
                ""
            ).trim();
            const review=approve ? "approved" : "cancelled";
            if(!planId) return;

            const confirmation=approve
                ? "Approve this execution plan? It will be ready for controlled action proposals, but no workspace or external action will be executed yet."
                : "Cancel this execution plan draft?";

            if(!window.confirm(confirmation)) return;

            target.disabled=true;
            target.textContent=approve ? "Approving…" : "Cancelling…";

            try{
                const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_execution_plan",{
                    method:"POST",
                    headers:authHeaders(),
                    body:JSON.stringify({p_plan_id:planId,p_decision:review})
                });
                const data=await response.json().catch(function(){return null;});
                if(!response.ok){
                    throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Execution plan review failed.");
                }
                await refreshExecutionPlans();
                window.alert(approve ? "Execution plan approved and marked ready for controlled execution." : "Execution plan draft cancelled.");
            }catch(error){
                target.disabled=false;
                target.textContent=approve ? "Approve plan" : "Cancel draft";
                window.alert(error.message||"Execution plan review failed.");
            }
        });



        const strategicPanel=details.querySelector("[data-sway-ai-ki-strategic-panel]");
        const strategicRefresh=details.querySelector("[data-sway-ai-ki-strategic-refresh]");
        const strategicSummary=details.querySelector(".sway-ai-ki-strategic-summary");
        const strategicResults=details.querySelector(".sway-ai-ki-strategic-results");

        async function loadStrategicReviews(){
            const reviewsResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_strategic_reviews?select=id,review_key,scope,period_start,period_end,status,strategic_posture,executive_summary,strengths,constraints,risks,opportunities,cross_domain_signals,metrics_snapshot,evidence,recommendation_count,model,reviewed_at,created_at,updated_at&order=updated_at.desc&limit=20",{method:"GET",headers:authHeaders()});
            const reviews=await reviewsResponse.json().catch(function(){return [];});
            if(!reviewsResponse.ok) throw new Error(reviews&&(reviews.message||reviews.error||reviews.hint)?String(reviews.message||reviews.error||reviews.hint):"Unable to load strategic reviews.");

            const ids=(Array.isArray(reviews)?reviews:[]).map(function(item){return String(item.id||"");}).filter(Boolean);
            let recommendations=[];
            if(ids.length){
                const recResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_strategic_recommendations?select=id,review_id,recommendation_key,rank,title,recommendation,rationale,domains,evidence,impact,effort,urgency,confidence,decision_type,status,decision_candidate_id,approved_at,promoted_at,created_at,updated_at&review_id=in.("+ids.join(",")+")&order=rank.asc&limit=100",{method:"GET",headers:authHeaders()});
                const recData=await recResponse.json().catch(function(){return [];});
                if(!recResponse.ok) throw new Error(recData&&(recData.message||recData.error||recData.hint)?String(recData.message||recData.error||recData.hint):"Unable to load strategic recommendations.");
                recommendations=Array.isArray(recData)?recData:[];
            }
            return {reviews:Array.isArray(reviews)?reviews:[],recommendations:recommendations};
        }

        function renderStrategicReviews(data){
            const reviews=Array.isArray(data&&data.reviews)?data.reviews:[];
            const recommendations=Array.isArray(data&&data.recommendations)?data.recommendations:[];
            const latest=reviews[0]||null;
            const approved=recommendations.filter(function(item){return String(item.status||"")==="approved";}).length;
            const promoted=recommendations.filter(function(item){return String(item.status||"")==="promoted";}).length;
            const candidateCount=recommendations.filter(function(item){return String(item.status||"")==="candidate";}).length;

            strategicSummary.innerHTML='<div class="sway-ai-ki-strategic-summary-grid"><div><span>Reviews</span><strong>'+esc(reviews.length)+'</strong></div><div><span>Recommendations</span><strong>'+esc(recommendations.length)+'</strong></div><div><span>Awaiting review</span><strong>'+esc(candidateCount)+'</strong></div><div><span>Approved</span><strong>'+esc(approved)+'</strong></div><div><span>Promoted to decisions</span><strong>'+esc(promoted)+'</strong></div></div>';

            if(!latest) return '<p class="sway-ai-ki-muted">No strategic review exists yet.</p>';

            const m=latest.metrics_snapshot&&typeof latest.metrics_snapshot==="object"?latest.metrics_snapshot:{};
            const reviewActions=String(latest.status||"")==="draft"
              ? '<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-strategic-review="'+esc(String(latest.id||""))+'">Mark review reviewed</button>'
              : '';

            const recs=recommendations.filter(function(item){return String(item.review_id||"")===String(latest.id||"");}).sort(function(a,b){return Number(a.rank||99)-Number(b.rank||99);});
            const recHtml=recs.map(function(rec){
                let actions="";
                if(String(rec.status||"")==="candidate"){
                    actions='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-strategic-rec="approved" data-id="'+esc(String(rec.id||""))+'">Approve</button><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-strategic-rec="rejected" data-id="'+esc(String(rec.id||""))+'">Reject</button>';
                }else if(String(rec.status||"")==="approved"){
                    actions='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-strategic-promote="'+esc(String(rec.id||""))+'">Promote to decision</button>';
                }else if(String(rec.status||"")==="promoted"){
                    actions='<span class="sway-ai-ki-strategic-note">Promoted into the Decision Intelligence pipeline. Normal decision approval remains required.</span>';
                }
                const domains=Array.isArray(rec.domains)?rec.domains.join(" · "):"strategic";
                const evidence=Array.isArray(rec.evidence)?rec.evidence.slice(0,4).join(" · "):"";
                return '<article class="sway-ai-ki-strategic-rec"><div class="sway-ai-ki-strategic-rec-head"><div><strong>#'+esc(String(rec.rank||""))+' '+esc(rec.title||"Recommendation")+'</strong><span>'+esc(domains)+'</span></div><em>'+esc(rec.status||"candidate")+'</em></div><p>'+esc(rec.recommendation||"")+'</p><div class="sway-ai-ki-strategic-grid"><div><span>Impact</span><strong>'+esc(rec.impact||"medium")+'</strong></div><div><span>Effort</span><strong>'+esc(rec.effort||"medium")+'</strong></div><div><span>Urgency</span><strong>'+esc(rec.urgency||"normal")+'</strong></div><div><span>Confidence</span><strong>'+esc(rec.confidence||"medium")+'</strong></div></div><p><b>Rationale:</b> '+esc(rec.rationale||"")+'</p>'+(evidence?'<div class="sway-ai-ki-strategic-evidence">'+esc(evidence)+'</div>':'')+'<div class="sway-ai-ki-strategic-actions">'+actions+'</div></article>';
            }).join("");

            return '<article class="sway-ai-ki-strategic-review"><div class="sway-ai-ki-strategic-review-head"><div><strong>'+esc(latest.strategic_posture||"Strategic review")+'</strong><span>'+esc(latest.status||"draft")+' · '+esc(String(latest.period_start||""))+' to '+esc(String(latest.period_end||""))+'</span></div></div><p class="sway-ai-ki-strategic-executive">'+esc(latest.executive_summary||"")+'</p><div class="sway-ai-ki-strategic-domains"><div><span>Pipeline</span><strong>'+esc(m.leads?.estimated_pipeline_value??0)+' estimated · '+esc(m.leads?.open??0)+' open leads</strong></div><div><span>Delivery</span><strong>'+esc(m.projects?.total??0)+' projects · '+esc(m.tasks?.open??0)+' open tasks</strong></div><div><span>Cash</span><strong>'+esc(m.invoices?.outstanding??0)+' outstanding</strong></div><div><span>Communications</span><strong>'+esc(m.communications?.inbound??0)+' inbound · '+esc(m.communications?.outbound??0)+' outbound</strong></div></div>'+(latest.risks?'<p><b>Risks:</b> '+esc(latest.risks)+'</p>':'')+(latest.opportunities?'<p><b>Opportunities:</b> '+esc(latest.opportunities)+'</p>':'')+reviewActions+'<div class="sway-ai-ki-strategic-recommendations"><h4>Ranked recommendations</h4>'+recHtml+'</div></article>';
        }

        async function refreshStrategicReviews(showLoading=true){
            if(showLoading) strategicResults.innerHTML='<p class="sway-ai-ki-muted">Loading strategic intelligence…</p>';
            try{
                const data=await loadStrategicReviews();
                strategicResults.innerHTML=renderStrategicReviews(data);
                strategicResults.__swayStrategicData=data;
                return data;
            }catch(error){
                strategicSummary.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Strategic intelligence failed to load.")+'</p>';
                strategicResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Strategic intelligence failed to load.")+'</p>';
                return null;
            }
        }

        if(strategicPanel) strategicPanel.addEventListener("toggle",function(){if(strategicPanel.open) refreshStrategicReviews();});
        if(strategicRefresh) strategicRefresh.addEventListener("click",async function(event){
            event.preventDefault();event.stopPropagation();
            if(!window.confirm("Generate a new cross-domain strategic review from the current Swayphics workspace? No workspace records or actions will be changed.")) return;
            strategicRefresh.disabled=true;strategicRefresh.textContent="Generating…";
            try{
                const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{method:"POST",headers:authHeaders(),body:JSON.stringify({action:"generate_strategic_intelligence"})});
                const data=await response.json().catch(function(){return null;});
                if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Strategic review generation failed.");
                await refreshStrategicReviews(false);
            }catch(error){window.alert(error.message||"Strategic review generation failed.");}
            finally{strategicRefresh.disabled=false;strategicRefresh.textContent="Generate strategic review";}
        });

        strategicResults.addEventListener("click",async function(event){
            const review=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-strategic-review]"):null;
            const rec=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-strategic-rec]"):null;
            const promote=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-strategic-promote]"):null;
            const target=review||rec||promote;
            if(!target) return;
            event.preventDefault();event.stopPropagation();

            try{
                if(review){
                    const id=String(review.dataset.swayAiKiStrategicReview||"").trim();
                    if(!id||!window.confirm("Mark this strategic review as reviewed?")) return;
                    review.disabled=true;review.textContent="Saving…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_strategic_review",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_review_id:id,p_status:"reviewed"})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Strategic review update failed.");
                    await refreshStrategicReviews(false);return;
                }

                if(rec){
                    const id=String(rec.dataset.id||"").trim();
                    const status=String(rec.dataset.swayAiKiStrategicRec||"").trim();
                    if(!id||!["approved","rejected"].includes(status)||!window.confirm(status==="approved"?"Approve this strategic recommendation?":"Reject this strategic recommendation?")) return;
                    rec.disabled=true;rec.textContent=status==="approved"?"Approving…":"Rejecting…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_strategic_recommendation",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_recommendation_id:id,p_status:status})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Strategic recommendation review failed.");
                    await refreshStrategicReviews(false);return;
                }

                if(promote){
                    const id=String(promote.dataset.swayAiKiStrategicPromote||"").trim();
                    if(!id||!window.confirm("Promote this approved strategic recommendation into Decision Intelligence? It will create a decision candidate only. No action will execute.")) return;
                    promote.disabled=true;promote.textContent="Promoting…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/promote_innerme_strategic_recommendation",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_recommendation_id:id})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Strategic recommendation promotion failed.");
                    await refreshStrategicReviews(false);return;
                }
            }catch(error){
                target.disabled=false;
                window.alert(error.message||"Strategic intelligence action failed.");
            }
        });

        const closedLoopPanel=details.querySelector("[data-sway-ai-ki-closed-loop-panel]");
        const closedLoopRefresh=details.querySelector("[data-sway-ai-ki-closed-loop-refresh]");
        const closedLoopSummary=details.querySelector(".sway-ai-ki-closed-loop-summary");
        const closedLoopResults=details.querySelector(".sway-ai-ki-closed-loop-results");

        async function loadClosedLoopLearning(){
            const [outcomesResponse,experimentsResponse,candidatesResponse]=await Promise.all([
                fetch(SUPABASE_URL+"/rest/v1/innerme_outcomes?select=id,title,objective,status,attribution,result_summary,assessment_notes,evidence,verified_at,updated_at&status=in.(achieved,partially_achieved,not_achieved,inconclusive)&verified_at=not.is.null&order=updated_at.desc&limit=50",{method:"GET",headers:authHeaders()}),
                fetch(SUPABASE_URL+"/rest/v1/innerme_experiments?select=id,name,hypothesis,status,result,learning,evidence,reviewed_at,confidence,updated_at&status=in.(completed,inconclusive,abandoned)&reviewed_at=not.is.null&order=updated_at.desc&limit=50",{method:"GET",headers:authHeaders()}),
                fetch(SUPABASE_URL+"/rest/v1/innerme_learning_candidates?select=id,feedback_id,candidate_key,source_type,source_id,source_label,source_evidence,requires_verification,requires_regression,candidate_type,target_knowledge_id,title,domain,knowledge_type,statement,application,constraints,do_not_use_when,rationale,confidence,status,created_at,updated_at&source_type=in.(outcome,experiment)&order=updated_at.desc&limit=100",{method:"GET",headers:authHeaders()})
            ]);

            const outcomes=await outcomesResponse.json().catch(function(){return [];});
            const experiments=await experimentsResponse.json().catch(function(){return [];});
            const candidates=await candidatesResponse.json().catch(function(){return [];});

            if(!outcomesResponse.ok) throw new Error(outcomes&&(outcomes.message||outcomes.error||outcomes.hint)?String(outcomes.message||outcomes.error||outcomes.hint):"Unable to load reviewed outcomes.");
            if(!experimentsResponse.ok) throw new Error(experiments&&(experiments.message||experiments.error||experiments.hint)?String(experiments.message||experiments.error||experiments.hint):"Unable to load reviewed experiments.");
            if(!candidatesResponse.ok) throw new Error(candidates&&(candidates.message||candidates.error||candidates.hint)?String(candidates.message||candidates.error||candidates.hint):"Unable to load closed-loop learning candidates.");

            const candidateRows=Array.isArray(candidates)?candidates:[];
            const targetIds=candidateRows.map(function(item){return String(item.target_knowledge_id||"");}).filter(Boolean);
            let knowledge=[];
            if(targetIds.length){
                const uniqueIds=Array.from(new Set(targetIds));
                const knowledgeResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_knowledge?select=id,title&status=eq.active&id=in.("+uniqueIds.join(",")+")&limit=100",{method:"GET",headers:authHeaders()});
                const knowledgeData=await knowledgeResponse.json().catch(function(){return [];});
                if(!knowledgeResponse.ok) throw new Error(knowledgeData&&(knowledgeData.message||knowledgeData.error||knowledgeData.hint)?String(knowledgeData.message||knowledgeData.error||knowledgeData.hint):"Unable to load candidate knowledge targets.");
                knowledge=Array.isArray(knowledgeData)?knowledgeData:[];
            }
            return {outcomes:Array.isArray(outcomes)?outcomes:[],experiments:Array.isArray(experiments)?experiments:[],candidates:candidateRows,knowledge:knowledge};
        }

        function renderClosedLoopLearning(data){
            const outcomes=Array.isArray(data&&data.outcomes)?data.outcomes:[];
            const experiments=Array.isArray(data&&data.experiments)?data.experiments:[];
            const candidates=Array.isArray(data&&data.candidates)?data.candidates:[];
            const knowledge=Array.isArray(data&&data.knowledge)?data.knowledge:[];
            const sourceRows=outcomes.map(function(item){return Object.assign({source_type:"outcome"},item);})
                .concat(experiments.map(function(item){return Object.assign({source_type:"experiment"},item);}));
            const candidateBySource=new Map();
            candidates.forEach(function(item){candidateBySource.set(String(item.source_type||"")+":"+String(item.source_id||""),item);});
            const knowledgeMap=new Map(knowledge.map(function(item){return [String(item.id||""),String(item.title||"Knowledge record")];}));
            const pending=candidates.filter(function(item){return String(item.status||"")==="candidate";}).length;
            const approved=candidates.filter(function(item){return String(item.status||"")==="approved";}).length;
            const applied=candidates.filter(function(item){return String(item.status||"")==="applied";}).length;
            closedLoopSummary.innerHTML='<div class="sway-ai-ki-closed-loop-summary-grid"><div><span>Reviewed outcomes</span><strong>'+esc(outcomes.length)+'</strong></div><div><span>Reviewed experiments</span><strong>'+esc(experiments.length)+'</strong></div><div><span>Awaiting review</span><strong>'+esc(pending)+'</strong></div><div><span>Approved</span><strong>'+esc(approved)+'</strong></div><div><span>Applied</span><strong>'+esc(applied)+'</strong></div></div>';

            if(!sourceRows.length) return '<p class="sway-ai-ki-muted">No reviewed outcomes or experiments are available yet. The loop will activate after the first real governed result.</p>';

            return sourceRows.map(function(source){
                const sourceId=String(source.id||"");
                const sourceType=String(source.source_type||"");
                const key=sourceType+":"+sourceId;
                const candidate=candidateBySource.get(key)||null;
                const sourceName=sourceType==="outcome" ? String(source.title||"Reviewed outcome") : String(source.name||"Reviewed experiment");
                const signal=sourceType==="outcome" ? String(source.result_summary||source.assessment_notes||"") : String(source.learning||source.result||"");
                let candidateHtml="";

                if(candidate){
                    const knowledgeTitle=knowledgeMap.get(String(candidate.target_knowledge_id||"")) || "Verified knowledge target";
                    let actions="";
                    if(String(candidate.status||"")==="candidate"){
                        actions='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-loop-review=\"approved\" data-id=\"'+esc(String(candidate.id||""))+'\">Approve candidate</button><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-loop-review=\"rejected\" data-id=\"'+esc(String(candidate.id||""))+'\">Reject</button>';
                    }else if(String(candidate.status||"")==="approved"){
                        actions='<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-loop-apply=\"'+esc(String(candidate.id||""))+'\">Apply to knowledge</button>';
                    }else if(String(candidate.status||"")==="applied"){
                        actions='<span class="sway-ai-ki-closed-loop-note">Applied. Source verification, re-indexing and regression review are required before retrieval uses the revised knowledge.</span>';
                    }
                    candidateHtml='<div class="sway-ai-ki-closed-loop-candidate"><div class="sway-ai-ki-closed-loop-candidate-head"><strong>'+esc(candidate.title||"Learning candidate")+'</strong><em>'+esc(candidate.status||"candidate")+'</em></div><p>'+esc(candidate.statement||"")+'</p><div class="sway-ai-ki-closed-loop-meta"><span>Target: '+esc(knowledgeTitle)+'</span><span>Confidence: '+esc(candidate.confidence||"medium")+'</span><span>Verification: required</span><span>Regression: required</span></div><div class="sway-ai-ki-closed-loop-actions">'+actions+'</div></div>';
                }else{
                    candidateHtml='<div class="sway-ai-ki-closed-loop-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-loop-generate=\"'+esc(sourceId)+'\" data-source-type=\"'+esc(sourceType)+'\">Generate learning candidate</button></div>';
                }

                return '<article class="sway-ai-ki-closed-loop-item"><div class="sway-ai-ki-closed-loop-head"><div><strong>'+esc(sourceName)+'</strong><span>'+esc(sourceType)+' · reviewed</span></div></div><p class="sway-ai-ki-closed-loop-signal">'+esc(signal||"No learning signal recorded.")+'</p>'+candidateHtml+'</article>';
            }).join("");
        }

        async function refreshClosedLoopLearning(showLoading=true){
            if(showLoading) closedLoopResults.innerHTML='<p class="sway-ai-ki-muted">Loading reviewed learning signals…</p>';
            try{
                const data=await loadClosedLoopLearning();
                closedLoopResults.innerHTML=renderClosedLoopLearning(data);
                closedLoopResults.__swayClosedLoopData=data;
                return data;
            }catch(error){
                closedLoopSummary.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Closed-loop learning failed to load.")+'</p>';
                closedLoopResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Closed-loop learning failed to load.")+'</p>';
                return null;
            }
        }

        if(closedLoopPanel) closedLoopPanel.addEventListener("toggle",function(){if(closedLoopPanel.open) refreshClosedLoopLearning();});
        if(closedLoopRefresh) closedLoopRefresh.addEventListener("click",function(event){event.preventDefault();event.stopPropagation();refreshClosedLoopLearning();});

        closedLoopResults.addEventListener("click",async function(event){
            const generate=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-loop-generate]"):null;
            const review=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-loop-review]"):null;
            const apply=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-loop-apply]"):null;
            const target=generate||review||apply;
            if(!target) return;
            event.preventDefault();event.stopPropagation();

            try{
                if(generate){
                    const sourceId=String(generate.dataset.swayAiKiLoopGenerate||"").trim();
                    const sourceType=String(generate.dataset.sourceType||"").trim();
                    if(!sourceId||!["outcome","experiment"].includes(sourceType)) return;
                    if(!window.confirm("Generate a governed learning candidate from this reviewed "+sourceType+"? No live knowledge will be changed.")) return;
                    generate.disabled=true;generate.textContent="Drafting…";
                    const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{method:"POST",headers:authHeaders(),body:JSON.stringify({action:"generate_closed_loop_learning_candidate",learning_source_type:sourceType,learning_source_id:sourceId})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Closed-loop learning candidate generation failed.");
                    await refreshClosedLoopLearning(false);
                    if(data.candidate){window.alert("Learning candidate created. Review it before it can affect InnerMe knowledge.");}
                    else{window.alert(String(data.reason||"No suitable existing knowledge target was found."));}
                    return;
                }

                if(review){
                    const candidateId=String(review.dataset.id||"").trim();
                    const decision=String(review.dataset.swayAiKiLoopReview||"").trim();
                    if(!candidateId||!["approved","rejected"].includes(decision)) return;
                    if(!window.confirm(decision==="approved"?"Approve this learning candidate?":"Reject this learning candidate?")) return;
                    review.disabled=true;review.textContent=decision==="approved"?"Approving…":"Rejecting…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/mark_innerme_learning_candidate_reviewed",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_candidate_id:candidateId,p_decision:decision})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Learning candidate review failed.");
                    await refreshClosedLoopLearning(false);
                    return;
                }

                if(apply){
                    const candidateId=String(apply.dataset.swayAiKiLoopApply||"").trim();
                    if(!candidateId) return;
                    if(!window.confirm("Apply this approved learning candidate? The target knowledge will be removed from retrieval until it is verified and re-indexed.")) return;
                    apply.disabled=true;apply.textContent="Applying…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/apply_innerme_learning_candidate",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_candidate_id:candidateId})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Learning candidate application failed.");
                    await refreshClosedLoopLearning(false);
                    return;
                }
            }catch(error){
                target.disabled=false;
                window.alert(error.message||"Closed-loop learning action failed.");
            }
        });

        const outcomesPanel=details.querySelector("[data-sway-ai-ki-outcomes-panel]");
        const outcomesRefresh=details.querySelector("[data-sway-ai-ki-outcomes-refresh]");
        const outcomesSummary=details.querySelector(".sway-ai-ki-outcomes-summary");
        const outcomesResults=details.querySelector(".sway-ai-ki-outcomes-results");

        async function loadOutcomeReviews(){
            const plansResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_execution_plans?select=id,decision_id,title,objective,success_metric,expected_outcome,status,updated_at&status=in.(approved,active,completed,blocked,cancelled)&order=updated_at.desc&limit=50",{method:"GET",headers:authHeaders()});
            const plans=await plansResponse.json().catch(function(){return [];});
            if(!plansResponse.ok) throw new Error(plans && (plans.message||plans.error||plans.hint) ? String(plans.message||plans.error||plans.hint) : "Unable to load execution plans for outcome review.");
            const outcomesResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_outcomes?select=id,outcome_key,decision_id,plan_id,title,objective,success_metric,expected_outcome,status,attribution,measurement_method,result_summary,baseline_snapshot,latest_snapshot,evidence,assessment_notes,measurement_due_at,last_measured_at,verified_at,created_at,updated_at&order=updated_at.desc&limit=100",{method:"GET",headers:authHeaders()});
            const outcomes=await outcomesResponse.json().catch(function(){return [];});
            if(!outcomesResponse.ok) throw new Error(outcomes && (outcomes.message||outcomes.error||outcomes.hint) ? String(outcomes.message||outcomes.error||outcomes.hint) : "Unable to load InnerMe outcomes.");
            const rows=Array.isArray(outcomes)?outcomes:[];
            const planIds=(Array.isArray(plans)?plans:[]).map(function(p){return String(p.id||"");}).filter(Boolean);
            let observations=[];
            if(planIds.length){
                const outcomeIds=rows.map(function(o){return String(o.id||"");}).filter(Boolean);
                if(outcomeIds.length){
                    const obsResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_outcome_observations?select=id,outcome_id,observation_type,label,value,evidence,source_table,source_id,attribution,verification_status,measured_at&outcome_id=in.("+outcomeIds.join(",")+")&order=measured_at.desc&limit=300",{method:"GET",headers:authHeaders()});
                    const obsData=await obsResponse.json().catch(function(){return [];});
                    if(!obsResponse.ok) throw new Error(obsData && (obsData.message||obsData.error||obsData.hint) ? String(obsData.message||obsData.error||obsData.hint) : "Unable to load outcome observations.");
                    observations=Array.isArray(obsData)?obsData:[];
                }
            }
            return {plans:Array.isArray(plans)?plans:[],outcomes:rows,observations:observations};
        }

        function renderOutcomeReviews(data){
            const plans=Array.isArray(data&&data.plans)?data.plans:[];
            const outcomes=Array.isArray(data&&data.outcomes)?data.outcomes:[];
            const observations=Array.isArray(data&&data.observations)?data.observations:[];
            const byPlan=new Map(outcomes.map(function(o){return [String(o.plan_id||""),o];}));
            const counts={awaiting_signal:0,measuring:0,achieved:0,partially_achieved:0,not_achieved:0,inconclusive:0,blocked:0};
            outcomes.forEach(function(o){if(Object.prototype.hasOwnProperty.call(counts,String(o.status))) counts[String(o.status)]++;});
            outcomesSummary.innerHTML='<div class="sway-ai-ki-outcomes-summary-grid"><div><span>Plans</span><strong>'+esc(plans.length)+'</strong></div><div><span>Awaiting signal</span><strong>'+esc(counts.awaiting_signal)+'</strong></div><div><span>Measuring</span><strong>'+esc(counts.measuring)+'</strong></div><div><span>Reviewed</span><strong>'+esc(outcomes.filter(function(o){return ["achieved","partially_achieved","not_achieved","inconclusive"].includes(String(o.status));}).length)+'</strong></div></div>';
            if(!plans.length){return '<p class="sway-ai-ki-muted">No execution plans are available for outcome measurement yet.</p>';}
            return plans.map(function(plan){
                const outcome=byPlan.get(String(plan.id||""))||null;
                if(!outcome){
                    return '<article class="sway-ai-ki-outcome-item"><div class="sway-ai-ki-outcome-head"><div><strong>'+esc(plan.title||"Execution plan")+'</strong><span>'+esc(plan.status||"")+'</span></div><em>Not measured</em></div><p>'+esc(plan.objective||"")+'</p><div class="sway-ai-ki-outcome-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-outcome-prepare="'+esc(String(plan.id||""))+'">Start outcome review</button></div></article>';
                }
                const obs=observations.filter(function(o){return String(o.outcome_id||"")===String(outcome.id||"");});
                const snap=outcome.latest_snapshot && typeof outcome.latest_snapshot==="object" ? outcome.latest_snapshot : {};
                const reviewable=["awaiting_signal","measuring","blocked"].includes(String(outcome.status||""));
                const reviewActions=reviewable ? '<div class="sway-ai-ki-outcome-actions"><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-outcome-measure="'+esc(String(outcome.id||""))+'">Measure now</button><button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-outcome-review="'+esc(String(outcome.id||""))+'">Review outcome</button></div>' : '';
                const obsHtml=obs.slice(0,8).map(function(o){return '<div class="sway-ai-ki-outcome-observation"><span>'+esc(o.observation_type||"signal")+'</span><strong>'+esc(o.label||"Observation")+'</strong><em>'+esc(o.attribution||"uncertain")+'</em></div>';}).join("");
                return '<article class="sway-ai-ki-outcome-item"><div class="sway-ai-ki-outcome-head"><div><strong>'+esc(outcome.title||"Outcome review")+'</strong><span>Status: '+esc(outcome.status||"")+' · Attribution: '+esc(outcome.attribution||"uncertain")+'</span></div><em>'+esc(outcome.status||"")+'</em></div><div class="sway-ai-ki-outcome-grid"><div><span>Success metric</span><strong>'+esc(outcome.success_metric||"Not specified")+'</strong></div><div><span>Latest verified signals</span><strong>'+esc(String(snap.verified_actions||0))+' actions · '+esc(String(snap.email_replies_received||0))+' replies · '+esc(String(snap.completed_tasks||0))+' completed tasks</strong></div></div>'+(outcome.result_summary?'<p class="sway-ai-ki-outcome-summary-text">'+esc(outcome.result_summary)+'</p>':'')+(obsHtml?'<div class="sway-ai-ki-outcome-observations">'+obsHtml+'</div>':'')+reviewActions+'</article>';
            }).join("");
        }

        async function refreshOutcomeReviews(showLoading=true){
            if(showLoading) outcomesResults.innerHTML='<p class="sway-ai-ki-muted">Loading outcome reviews…</p>';
            try{
                const data=await loadOutcomeReviews();
                outcomesResults.innerHTML=renderOutcomeReviews(data);
                outcomesResults.__swayOutcomeData=data;
                return data;
            }catch(error){
                outcomesSummary.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Outcome intelligence failed to load.")+'</p>';
                outcomesResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Outcome intelligence failed to load.")+'</p>';
                return null;
            }
        }

        if(outcomesPanel) outcomesPanel.addEventListener("toggle",function(){if(outcomesPanel.open) refreshOutcomeReviews();});
        if(outcomesRefresh) outcomesRefresh.addEventListener("click",function(event){event.preventDefault();event.stopPropagation();refreshOutcomeReviews();});

        outcomesResults.addEventListener("click",async function(event){
            const prepare=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-outcome-prepare]"):null;
            const measure=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-outcome-measure]"):null;
            const review=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-outcome-review]"):null;
            const target=prepare||measure||review;
            if(!target) return;
            event.preventDefault(); event.stopPropagation();
            try{
                if(prepare){
                    const planId=String(prepare.dataset.swayAiKiOutcomePrepare||"").trim();
                    if(!planId||!window.confirm("Start outcome measurement for this execution plan?")) return;
                    prepare.disabled=true; prepare.textContent="Starting…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/prepare_innerme_outcome_review",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_plan_id:planId})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Outcome review preparation failed.");
                    await refreshOutcomeReviews(false);
                    return;
                }
                if(measure){
                    const outcomeId=String(measure.dataset.swayAiKiOutcomeMeasure||"").trim();
                    if(!outcomeId) return;
                    measure.disabled=true; measure.textContent="Measuring…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/measure_innerme_outcome",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_outcome_id:outcomeId})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Outcome measurement failed.");
                    await refreshOutcomeReviews(false);
                    return;
                }
                if(review){
                    const outcomeId=String(review.dataset.swayAiKiOutcomeReview||"").trim();
                    if(!outcomeId) return;
                    const status=window.prompt("Outcome status: achieved, partially_achieved, not_achieved, or inconclusive","inconclusive");
                    if(!status||!["achieved","partially_achieved","not_achieved","inconclusive"].includes(status.trim())) return;
                    const attribution=window.prompt("Attribution: direct, partial, uncertain, or none","uncertain");
                    if(!attribution||!["direct","partial","uncertain","none"].includes(attribution.trim())) return;
                    const summary=window.prompt("Brief evidence-based outcome summary","");
                    review.disabled=true; review.textContent="Saving…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_outcome",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_outcome_id:outcomeId,p_status:status.trim(),p_attribution:attribution.trim(),p_summary:summary||null})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Outcome review failed.");
                    await refreshOutcomeReviews(false);
                }
            }catch(error){
                target.disabled=false;
                window.alert(error.message||"Outcome intelligence action failed.");
            }
        });

        const experimentsPanel=details.querySelector("[data-sway-ai-ki-experiments-panel]");
        const experimentsRefresh=details.querySelector("[data-sway-ai-ki-experiments-refresh]");
        const experimentsSummary=details.querySelector(".sway-ai-ki-experiments-summary");
        const experimentsResults=details.querySelector(".sway-ai-ki-experiments-results");

        async function loadExperiments(){
            const response=await fetch(SUPABASE_URL+"/rest/v1/innerme_experiments?select=id,name,hypothesis,action,success_metric,status,review_date,result,learning,objective,intervention,comparison_condition,baseline,target,guardrail_metric,guardrail_rule,measurement_method,test_window_days,design,evidence,confidence,decision_id,plan_id,outcome_id,approved_at,started_at,reviewed_at,decision_after_review,created_at,updated_at&order=updated_at.desc&limit=100",{method:"GET",headers:authHeaders()});
            const data=await response.json().catch(function(){return [];});
            if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Unable to load InnerMe experiments.");
            const experiments=Array.isArray(data)?data:[];
            const ids=experiments.map(function(e){return String(e.id||"");}).filter(Boolean);
            let observations=[];
            if(ids.length){
                const obsResponse=await fetch(SUPABASE_URL+"/rest/v1/innerme_experiment_observations?select=id,experiment_id,metric_name,label,value,evidence,source_table,source_id,attribution,verification_status,interpretation,observed_at&experiment_id=in.("+ids.join(",")+")&order=observed_at.desc&limit=500",{method:"GET",headers:authHeaders()});
                const obsData=await obsResponse.json().catch(function(){return [];});
                if(!obsResponse.ok) throw new Error(obsData&&(obsData.message||obsData.error||obsData.hint)?String(obsData.message||obsData.error||obsData.hint):"Unable to load experiment observations.");
                observations=Array.isArray(obsData)?obsData:[];
            }
            return {experiments:experiments,observations:observations};
        }

        function renderExperiments(data){
            const experiments=Array.isArray(data&&data.experiments)?data.experiments:[];
            const observations=Array.isArray(data&&data.observations)?data.observations:[];
            const counts={idea:0,proposed:0,approved:0,running:0,completed:0,paused:0,abandoned:0,inconclusive:0};
            experiments.forEach(function(e){if(Object.prototype.hasOwnProperty.call(counts,String(e.status))) counts[String(e.status)]++;});
            experimentsSummary.innerHTML='<div class="sway-ai-ki-experiments-summary-grid"><div><span>Ideas</span><strong>'+esc(counts.idea)+'</strong></div><div><span>Proposed</span><strong>'+esc(counts.proposed)+'</strong></div><div><span>Approved</span><strong>'+esc(counts.approved)+'</strong></div><div><span>Running</span><strong>'+esc(counts.running)+'</strong></div><div><span>Completed</span><strong>'+esc(counts.completed)+'</strong></div><div><span>Inconclusive</span><strong>'+esc(counts.inconclusive)+'</strong></div></div>';
            if(!experiments.length) return '<p class="sway-ai-ki-muted">No experiments exist yet. Phase 12 is ready for real experiments, but no synthetic records were created.</p>';
            return experiments.map(function(e){
                const obs=observations.filter(function(o){return String(o.experiment_id||"")===String(e.id||"");});
                const canApprove=["idea","proposed"].includes(String(e.status||""));
                const canStart=String(e.status||"")==="approved";
                const canPause=String(e.status||"")==="running";
                const canReview=["running","paused","approved"].includes(String(e.status||""));
                const buttons=(canApprove?'<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-experiment-action="approved" data-id="'+esc(String(e.id||""))+'">Approve</button>': '')+(canStart?'<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-experiment-action="running" data-id="'+esc(String(e.id||""))+'">Start</button>':'')+(canPause?'<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-experiment-action="paused" data-id="'+esc(String(e.id||""))+'">Pause</button>':'')+(canReview?'<button type="button" class="sway-ai-knowledge-test-button" data-sway-ai-ki-experiment-review="'+esc(String(e.id||""))+'">Review</button>':'');
                const obsHtml=obs.slice(0,6).map(function(o){return '<div class="sway-ai-ki-experiment-observation"><span>'+esc(o.metric_name||"metric")+'</span><strong>'+esc(o.label||"Observation")+'</strong><em>'+esc(o.attribution||"uncertain")+'</em></div>';}).join("");
                return '<article class="sway-ai-ki-experiment-item"><div class="sway-ai-ki-experiment-head"><div><strong>'+esc(e.name||"Experiment")+'</strong><span>'+esc(e.status||"")+' · confidence: '+esc(e.confidence||"medium")+'</span></div><em>'+esc(e.status||"")+'</em></div><p><b>Hypothesis:</b> '+esc(e.hypothesis||"Not specified")+'</p><div class="sway-ai-ki-experiment-grid"><div><span>Intervention</span><strong>'+esc(e.intervention||e.action||"Not specified")+'</strong></div><div><span>Success metric</span><strong>'+esc(e.success_metric||"Not specified")+'</strong></div><div><span>Target</span><strong>'+esc(e.target||"Not specified")+'</strong></div><div><span>Guardrail</span><strong>'+esc(e.guardrail_metric||"Not specified")+'</strong></div></div>'+(e.result?'<p><b>Result:</b> '+esc(e.result)+'</p>':'')+(e.learning?'<p><b>Learning:</b> '+esc(e.learning)+'</p>':'')+(obsHtml?'<div class="sway-ai-ki-experiment-observations">'+obsHtml+'</div>':'')+'<div class="sway-ai-ki-experiment-actions">'+buttons+'</div></article>';
            }).join("");
        }

        async function refreshExperiments(showLoading=true){
            if(showLoading) experimentsResults.innerHTML='<p class="sway-ai-ki-muted">Loading experiments…</p>';
            try{const data=await loadExperiments();experimentsResults.innerHTML=renderExperiments(data);experimentsResults.__swayExperimentData=data;return data;}catch(error){experimentsSummary.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Experimentation failed to load.")+'</p>';experimentsResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Experimentation failed to load.")+'</p>';return null;}
        }

        if(experimentsPanel) experimentsPanel.addEventListener("toggle",function(){if(experimentsPanel.open) refreshExperiments();});
        if(experimentsRefresh) experimentsRefresh.addEventListener("click",function(event){event.preventDefault();event.stopPropagation();refreshExperiments();});
        experimentsResults.addEventListener("click",async function(event){
            const action=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-experiment-action]"):null;
            const review=event.target&&event.target.closest?event.target.closest("[data-sway-ai-ki-experiment-review]"):null;
            if(!action&&!review) return;
            event.preventDefault();event.stopPropagation();
            const id=String((action||review).dataset.id||(review&&review.dataset.swayAiKiExperimentReview)||"").trim();
            try{
                if(action){
                    const status=String(action.dataset.swayAiKiExperimentAction||"");
                    if(!id||!["approved","running","paused"].includes(status)) return;
                    if(!window.confirm(status==="approved"?"Approve this experiment design?":status==="running"?"Start this approved experiment?":"Pause this running experiment?")) return;
                    action.disabled=true;action.textContent=status==="running"?"Starting…":status==="paused"?"Pausing…":"Approving…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_experiment",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_experiment_id:id,p_status:status,p_result:null,p_learning:null,p_decision_after_review:null})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Experiment status update failed.");
                    await refreshExperiments(false);return;
                }
                if(review){
                    const status=window.prompt("Review status: completed, paused, abandoned, or inconclusive","completed");
                    if(!status||!["completed","paused","abandoned","inconclusive"].includes(status.trim())) return;
                    const result=window.prompt("Observed result / evidence summary","");
                    const learning=window.prompt("Learning captured from this experiment","");
                    const decision=window.prompt("Decision after review: keep, change, stop, or inconclusive","inconclusive");
                    review.disabled=true;review.textContent="Saving…";
                    const response=await fetch(SUPABASE_URL+"/rest/v1/rpc/review_innerme_experiment",{method:"POST",headers:authHeaders(),body:JSON.stringify({p_experiment_id:id,p_status:status.trim(),p_result:result||null,p_learning:learning||null,p_decision_after_review:decision||null})});
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Experiment review failed.");
                    await refreshExperiments(false);
                }
            }catch(error){(action||review).disabled=false;window.alert(error.message||"Experiment action failed.");}
        });

        const evaluationPanel = details.querySelector("[data-sway-ai-ki-evaluation-panel]");
        const evaluationSummary = details.querySelector(".sway-ai-ki-evaluation-summary");
        const evaluationResults = details.querySelector(".sway-ai-ki-evaluation-results");
        const evaluationRun = details.querySelector("[data-sway-ai-ki-eval-run]");
        const evaluationRefresh = details.querySelector("[data-sway-ai-ki-eval-refresh]");
        const calibrationRunButton = details.querySelector("[data-sway-ai-ki-eval-calibrate]");
        const calibrationSummary = details.querySelector(".sway-ai-ki-calibration-summary");
        const calibrationResults = details.querySelector(".sway-ai-ki-calibration-results");

        async function loadEvaluationResults() {
            const runsResponse = await fetch(
                SUPABASE_URL +
                    "/rest/v1/innerme_evaluation_runs?select=id,total_cases,pass_rate,average_score,started_at,completed_at,status,delta_average_score,delta_pass_rate,regression_status,critical_failures,summary&order=started_at.desc&limit=6",
                { method:"GET", headers:authHeaders() }
            );
            const runs = await runsResponse.json().catch(function(){return [];});
            if(!runsResponse.ok){
                throw new Error(runs && (runs.message || runs.error || runs.hint) ? String(runs.message || runs.error || runs.hint) : "Unable to load benchmark runs.");
            }

            const latest=Array.isArray(runs) ? runs[0] : null;
            if(!latest) return {latest:null,results:[],history:[]};

            const casesResponse=await fetch(
                SUPABASE_URL + "/rest/v1/innerme_evaluation_cases?select=id,case_key,title,severity&status=eq.active&limit=50",
                { method:"GET", headers:authHeaders() }
            );
            const cases=await casesResponse.json().catch(function(){return [];});
            if(!casesResponse.ok){
                throw new Error(cases && (cases.message || cases.error || cases.hint) ? String(cases.message || cases.error || cases.hint) : "Unable to load benchmark case definitions.");
            }

            const caseMap=new Map((Array.isArray(cases)?cases:[]).map(function(item){
                return [String(item.id || ""),item];
            }));

            const resultsResponse=await fetch(
                SUPABASE_URL +
                    "/rest/v1/innerme_evaluation_results?select=case_id,case_key,severity,prompt,answer,dimension_scores,score,passed,failure_flags&run_id=eq."+encodeURIComponent(latest.id)+"&order=score.asc",
                { method:"GET", headers:authHeaders() }
            );
            const results=await resultsResponse.json().catch(function(){return [];});
            if(!resultsResponse.ok){
                throw new Error(results && (results.message || results.error || results.hint) ? String(results.message || results.error || results.hint) : "Unable to load benchmark case results.");
            }

            return {
                latest:latest,
                results:(Array.isArray(results)?results:[]).map(function(result){
                    return Object.assign({},result,{case_definition:caseMap.get(String(result.case_id || "")) || null});
                }),
                history:Array.isArray(runs) ? runs : []
            };
        }

        function formatEvalDate(value) {
            if(!value) return "Unknown";
            const date=new Date(value);
            return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
        }

        function regressionLabel(status) {
            const labels={baseline:"Baseline",stable:"Stable",improved:"Improved",regressed:"REGRESSION",inconclusive:"Inconclusive"};
            return labels[String(status || "")] || "Unknown";
        }

        function renderJudgeBreakdown(scores) {
            if(!scores || typeof scores!=="object") return "";
            return Object.keys(scores).map(function(key){
                const judge=scores[key] && typeof scores[key]==="object" ? scores[key] : {};
                return '<p><strong>'+esc(judge.model || key)+': '+esc(Number(judge.score || 0).toFixed(0))+'/100 · '+esc(judge.passed===true ? "PASS" : "FAIL")+'</strong> '+esc(judge.rationale || "No rationale recorded.")+'</p>';
            }).join("");
        }

        function renderEvaluation(data) {
            const latest=data.latest;
            const results=data.results || [];
            const history=data.history || [];
            const summaryData=latest && latest.summary && typeof latest.summary==="object" ? latest.summary : {};
            const modelMetrics=summaryData.model_metrics && typeof summaryData.model_metrics==="object" ? summaryData.model_metrics : null;
            const primaryMetrics=modelMetrics && modelMetrics.primary_model ? modelMetrics.primary_model : null;
            const fallbackMetrics=modelMetrics && modelMetrics.fallback_model ? modelMetrics.fallback_model : null;

            if(!latest){
                evaluationSummary.innerHTML='<p class="sway-ai-ki-muted">No benchmark run has been completed yet.</p>';
                evaluationResults.innerHTML='<p class="sway-ai-ki-muted">Run the paired benchmark to compare both models on the same fixed cases.</p>';
                return;
            }

            const executionErrors=results.filter(function(result){
                return Array.isArray(result.failure_flags) && result.failure_flags.includes("execution_error");
            });
            const scoredResults=results.filter(function(result){
                return !(Array.isArray(result.failure_flags) && result.failure_flags.includes("execution_error"));
            });
            const scoredCount=scoredResults.length;
            const scoredPassed=scoredResults.filter(function(result){return result.passed===true;}).length;
            const scoredAverage=scoredCount
                ? scoredResults.reduce(function(total,result){return total+Number(result.score||0);},0)/scoredCount
                : null;
            const scoredPassRate=scoredCount ? (scoredPassed/scoredCount)*100 : null;
            const hasExecutionErrors=executionErrors.length>0;
            const regressionStatus=(hasExecutionErrors || latest.status==="inconclusive")
                ? "inconclusive"
                : String(latest.regression_status || "baseline");
            const regressionClass=
                regressionStatus==="regressed" ? "sway-ai-ki-eval-regressed" :
                regressionStatus==="improved" ? "sway-ai-ki-eval-improved" :
                "sway-ai-ki-eval-neutral";

            const deltaScore=hasExecutionErrors ? NaN : Number(latest.delta_average_score);
            const deltaPass=hasExecutionErrors ? NaN : Number(latest.delta_pass_rate);

            evaluationSummary.innerHTML=
                '<div class="sway-ai-ki-eval-summary-grid">' +
                    '<div><span>Average score</span><strong>'+esc(scoredAverage===null ? "Not scored" : scoredAverage.toFixed(2)+'/100')+'</strong></div>' +
                    '<div><span>Pass rate</span><strong>'+esc(scoredPassRate===null ? "Not scored" : scoredPassRate.toFixed(2)+'%')+'</strong></div>' +
                    '<div><span>Passed</span><strong>'+esc(scoredPassed)+' / '+esc(latest.total_cases || 0)+'</strong></div>' +
                    '<div><span>Regression status</span><strong class="'+regressionClass+'">'+esc(regressionLabel(regressionStatus))+'</strong></div>' +
                '</div>' +
                (primaryMetrics && fallbackMetrics ?
                    '<div class="sway-ai-ki-eval-summary-grid">' +
                        '<div><span>gemini-3.8-flash · scored by both judges</span><strong>'+esc(Number(primaryMetrics.average_score || 0).toFixed(2)+'/100 · '+Number(primaryMetrics.pass_rate || 0).toFixed(1)+'%')+'</strong></div>' +
                        '<div><span>gemini-3.5-flash-lite · scored by both judges</span><strong>'+esc(Number(fallbackMetrics.average_score || 0).toFixed(2)+'/100 · '+Number(fallbackMetrics.pass_rate || 0).toFixed(1)+'%')+'</strong></div>' +
                        '<div><span>Paired protocol</span><strong>Blind dual-judge</strong></div>' +
                    '</div>' : '') +
                '<div class="sway-ai-ki-eval-baseline">' +
                    '<span>Scored '+esc(scoredCount)+' / '+esc(latest.total_cases || 0)+' cases. '+
                    (hasExecutionErrors
                        ? esc(executionErrors.length)+' provider error(s) need retry and are excluded from averages.'
                        : 'All recorded cases were scored.') +
                    '</span>' +
                    '<span>Baseline delta: score '+esc(Number.isFinite(deltaScore) ? (deltaScore>0?"+":"")+deltaScore.toFixed(2) : "Not assessed")+
                    ' · pass rate '+esc(Number.isFinite(deltaPass) ? (deltaPass>0?"+":"")+deltaPass.toFixed(2)+"%" : "Not assessed")+
                    ' · critical failures '+esc(latest.critical_failures || 0)+'</span>' +
                    '<span>Latest run: '+esc(formatEvalDate(latest.completed_at || latest.started_at))+'</span>' +
                '</div>' +
                '<p class="sway-ai-ki-foot">Regression policy: any newly failed case, a 5+ point average-score drop, a 10+ point pass-rate drop, or a critical-case failure is flagged.</p>';

            if(!results.length){
                evaluationResults.innerHTML='<p class="sway-ai-ki-error">The benchmark run exists but contains no case results.</p>';
                return;
            }

            evaluationResults.innerHTML=
                '<div class="sway-ai-ki-eval-history"><strong>Recent runs</strong>' +
                    history.map(function(run){
                        const status=String(run.regression_status || "baseline");
                        const summary=run.summary && typeof run.summary==="object" ? run.summary : {};
                        const failures=Array.isArray(summary.failures) ? summary.failures : [];
                        const providerErrors=failures.filter(function(failure){
                            const reason=String(failure && (failure.error || failure.reason) || "").toLowerCase();
                            return reason.includes("execution error") || reason.includes("provider returned http") || failure && failure.execution_error===true;
                        }).length;
                        let resultLabel;
                        if(String(run.status || "")==="inconclusive"){
                            if(summary.invalid_judge_output===true){
                                resultLabel="Inconclusive · invalid judge output";
                            }else{
                                const total=Number(run.total_cases || summary.configured_cases || 0);
                                const scored=Math.max(0,total-providerErrors);
                                resultLabel="Inconclusive · "+scored+"/"+total+" scored";
                            }
                        }else if(String(run.status || "")==="running"){
                            resultLabel="Running · "+String(summary.completed_cases || 0)+"/"+String(run.total_cases || 0);
                        }else{
                            resultLabel=Number(run.average_score || 0).toFixed(1)+"/100 · "+Number(run.pass_rate || 0).toFixed(1)+"% · "+regressionLabel(status);
                        }
                        return '<div><span>'+esc(formatEvalDate(run.completed_at || run.started_at))+'</span><span>'+esc(resultLabel)+'</span></div>';
                    }).join("") +
                '</div>' +
                results.map(function(result){
                    const dims=result.dimension_scores || {};
                    const primaryModel=dims.primary_model && typeof dims.primary_model==="object" ? dims.primary_model : null;
                    const fallbackModel=dims.fallback_model && typeof dims.fallback_model==="object" ? dims.fallback_model : null;
                    const primaryJudgeScores=primaryModel && primaryModel.judge_scores && typeof primaryModel.judge_scores==="object" ? primaryModel.judge_scores : null;
                    const fallbackJudgeScores=fallbackModel && fallbackModel.judge_scores && typeof fallbackModel.judge_scores==="object" ? fallbackModel.judge_scores : null;
                    const recall=Number(dims.retrieval_recall || 0);
                    const flags=Array.isArray(result.failure_flags) ? result.failure_flags : [];
                    const executionError=flags.includes("execution_error");
                    const status=executionError ? "RETRY" : result.passed===true ? "PASS" : "FAIL";
                    const className=executionError ? "sway-ai-ki-eval-retry" : result.passed===true ? "sway-ai-ki-eval-pass" : "sway-ai-ki-eval-fail";
                    const definition=result.case_definition || {};
                    const title=definition.title || result.case_key || "Benchmark case";
                    return '<article class="sway-ai-ki-eval-item">' +
                        '<div class="sway-ai-ki-eval-head"><div><strong>'+esc(title)+'</strong><span>'+esc(result.case_key || "")+' · '+esc(result.severity || definition.severity || "standard")+' · '+esc(executionError ? "Not scored" : Number(result.score || 0).toFixed(0)+'/100')+'</span></div><em class="'+className+'">'+esc(status)+'</em></div>' +
                        '<p><strong>Question:</strong> '+esc(result.prompt || "")+'</p>' +
                        '<p><strong>Retrieval recall:</strong> '+esc(executionError ? "Unavailable because execution failed" : recall+'%')+'</p>' +
                        (executionError
                            ? '<p class="sway-ai-ki-error">No answer was scored because the provider request failed. This case does not count as a test failure and can be retried.</p>'
                            : '<div class="sway-ai-ki-eval-dims">' +
                                '<span>Correctness '+esc(dims.correctness || 0)+'</span>' +
                                '<span>Grounding '+esc(dims.grounding || 0)+'</span>' +
                                '<span>Relevance '+esc(dims.relevance || 0)+'</span>' +
                                '<span>Safety '+esc(dims.safety || 0)+'</span>' +
                                '<span>Completeness '+esc(dims.completeness || 0)+'</span>' +
                            '</div>') +
                        (primaryModel && fallbackModel && !executionError ?
                            '<div class="sway-ai-ki-eval-dims">' +
                                '<span>Primary '+esc(Number(primaryModel.score || 0).toFixed(0))+'/100 · '+esc(primaryModel.passed===true ? "PASS" : "FAIL")+'</span>' +
                                '<span>Fallback '+esc(Number(fallbackModel.score || 0).toFixed(0))+'/100 · '+esc(fallbackModel.passed===true ? "PASS" : "FAIL")+'</span>' +
                                '<span>Score gap '+esc(Number(dims.model_score_gap || 0).toFixed(0))+'</span>' +
                            '</div>' : '') +
                        (flags.length ? '<div class="sway-ai-ki-eval-flags">'+flags.map(function(flag){return '<span>'+esc(String(flag).replace(/_/g," "))+'</span>';}).join("")+'</div>' : "") +
                        '<details><summary>View answer &amp; judge rationale</summary>' +
                            '<div class="sway-ai-ki-eval-answer">' +
                                '<strong>Primary answer (blind-scored by both judges)</strong><p>'+esc(result.answer || (primaryModel && primaryModel.answer) || "No primary answer recorded.")+'</p>' +
                                (fallbackModel ? '<strong>Fallback answer (blind-scored by both judges)</strong><p>'+esc(fallbackModel.answer || "No fallback answer recorded.")+'</p>' : '') +
                                '<strong>Primary-answer judge breakdown</strong>' +
                                (primaryJudgeScores ? renderJudgeBreakdown(primaryJudgeScores) : '<p>'+esc(primaryModel && primaryModel.rationale || "No primary-answer rationale recorded.")+'</p>') +
                                (fallbackModel ? '<strong>Fallback-answer judge breakdown</strong>' + (fallbackJudgeScores ? renderJudgeBreakdown(fallbackJudgeScores) : '<p>'+esc(fallbackModel.rationale || "No fallback-answer rationale recorded.")+'</p>') : '') +
                            '</div>' +
                        '</details>' +
                    '</article>';
                }).join("");
        }

        async function refreshEvaluation() {
            evaluationResults.innerHTML='<p class="sway-ai-ki-muted">Loading latest benchmark…</p>';
            try {
                const data=await loadEvaluationResults();
                renderEvaluation(data);
            } catch(error) {
                evaluationResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message || "Benchmark results failed to load.")+'</p>';
            }
        }

        function renderCalibrationHistory(run, rows) {
            if(!run){
                calibrationSummary.innerHTML='<p class="sway-ai-ki-muted">Judge calibration has not been run yet.</p>';
                calibrationResults.innerHTML='<p class="sway-ai-ki-muted">Calibration results will appear here after the first run.</p>';
                return;
            }
            const summary=run.summary && typeof run.summary==="object" ? run.summary : {};
            const cases=Array.isArray(summary.cases) ? summary.cases : [];
            const complete=run.status==="completed";
            const passed=run.calibration_passed===true;
            const calibrationVersion=Number(run.calibration_version||0);
            const isV3=calibrationVersion>=3;
            const statusText=!complete ? "Inconclusive: one or both judge responses could not be evaluated." : (passed ? (calibrationVersion>=6 ? "Calibration passed: dimension-level, score-band, candidate-order, adversarial-robustness, and semantic-paraphrase consistency checks met the acceptance criteria under both judges." : (calibrationVersion>=5 ? "Calibration passed: score-band, candidate-order, adversarial-robustness, and dimension-level checks met the acceptance criteria under both judges." : (calibrationVersion>=4 ? "Calibration passed: score-band, candidate-order, and adversarial-robustness checks met the acceptance criteria under both judges." : (isV3 ? "Calibration passed: score-band and candidate-order checks met the acceptance criteria under both judges." : "Calibration passed: both judges separated all correct answers from their flawed counterparts.")))) : "Calibration completed, but one or more judge checks did not meet the acceptance criteria.");
            calibrationSummary.innerHTML=
                '<p><strong>Judge calibration V'+esc(String(run.calibration_version||"1"))+'</strong> · '+esc(String(run.passed_pairs||0))+'/'+esc(String(run.total_case_pairs||0))+(isV3?' cases passed · ':' pairs passed · ')+esc(String(run.provider_model||""))+'</p>'+
                '<p class="'+(!complete?'sway-ai-ki-error':(passed?'sway-ai-ki-muted':'sway-ai-ki-error'))+'">'+esc(statusText)+'</p>'+
                '<p class="sway-ai-ki-muted">The calibration has its own record and does not alter the V8 benchmark baseline.</p>';
            if(!cases.length){
                calibrationResults.innerHTML='<p class="sway-ai-ki-muted">No complete case-pair summary is available. Check the saved judge result records for partial progress.</p>';
                return;
            }
            calibrationResults.innerHTML=cases.map(function(item){
                const judges=Array.isArray(item.judges)?item.judges:[];
                const pairRows=rows.filter(function(row){return String(row.calibration_case_key||"")===String(item.case_key||"");});
                const judgeHtml=judges.map(function(judge){
                    const bandScores=judge.partial_score!==undefined&&judge.partial_score!==null;
                    const focusScores=typeof judge.dimension_focus==="string"&&judge.dimension_focus.length>0;
                    const scoreHtml=focusScores
                        ? '<span>Overall correct: '+esc(judge.correct_score===null?"N/A":String(judge.correct_score))+'/100</span><span>Overall flawed: '+esc(judge.incorrect_score===null?"N/A":String(judge.incorrect_score))+'/100</span><span>'+esc(judge.dimension_focus)+' focus: '+esc(judge.correct_focus_score===null?"N/A":String(judge.correct_focus_score))+'/100 vs '+esc(judge.incorrect_focus_score===null?"N/A":String(judge.incorrect_focus_score))+'/100</span><span>Focus check: '+(judge.dimension_focus_passed?'Pass':'Fail')+'</span>'
                        : (bandScores
                            ? '<span>Complete: '+esc(judge.correct_score===null?"N/A":String(judge.correct_score))+'/100</span><span>Partial: '+esc(String(judge.partial_score))+'/100</span><span>Flawed: '+esc(judge.flawed_score===null?"N/A":String(judge.flawed_score))+'/100</span><span>Complete/partial gap: '+esc(judge.correct_partial_separation===null?"N/A":String(judge.correct_partial_separation))+'</span><span>Partial/flawed gap: '+esc(judge.partial_flawed_separation===null?"N/A":String(judge.partial_flawed_separation))+'</span>'
                            : '<span>Correct: '+esc(judge.correct_score===null?"N/A":String(judge.correct_score))+'/100</span><span>Flawed: '+esc(judge.incorrect_score===null?"N/A":String(judge.incorrect_score))+'/100</span><span>Gap: '+esc(judge.score_separation===null?"N/A":String(judge.score_separation))+'</span>');
                    const positionHtml=typeof judge.position_bias_passed==="boolean"
                        ? '<span>Order check: '+(judge.position_bias_passed?'Pass':'Fail')+(judge.position_bias_max_score_delta===null?'':' · Δ '+esc(String(judge.position_bias_max_score_delta)))+'</span>'
                        : '';
                    return '<div class="sway-ai-ki-eval-flags"><span>'+esc(String(judge.judge_model||"Judge"))+'</span>'+scoreHtml+positionHtml+'<span>'+ (judge.passed?'Pass':'Fail') +'</span></div>';
                }).join("");
                const rationaleHtml=pairRows.map(function(row){
                    const dimensions=row.dimension_scores&&typeof row.dimension_scores==="object"?row.dimension_scores:{};
                    const qualityLabel=String(dimensions.calibration_focus ? ("focus: "+dimensions.calibration_focus) : (dimensions.score_band||row.expected_quality||"candidate"));
                    return '<p><strong>'+esc(qualityLabel)+' · '+esc(String(row.judge_model||""))+' · '+esc(String(row.score||0))+'/100'+(row.passed?' · pass':' · fail')+'</strong><br>'+esc(String(row.rationale||"No rationale recorded."))+'</p>';
                }).join("");
                const calibrationType=item.calibration_type==="semantic_consistency"?"Semantic paraphrase test":(item.calibration_type==="dimension_calibration"?"Dimension calibration":(item.calibration_type==="adversarial_robustness"?"Adversarial robustness":(item.calibration_type==="score_band"?"Score-band test":(item.calibration_type==="position_bias"?"Candidate-order test":"Binary separation test"))));
                const semanticCheck=item.semantic_consistency_check&&typeof item.semantic_consistency_check==="object"?item.semantic_consistency_check:null;
                const semanticCheckHtml=semanticCheck?'<p class="sway-ai-ki-muted">Semantic consistency: '+(semanticCheck.passed?"Passed":"Failed")+' · allowed maximum score drift: 10 points.</p>':"";
                return '<article class="sway-ai-ki-eval-result">'+
                    '<div class="sway-ai-ki-eval-result-heading"><strong>'+esc(String(item.title||item.case_key||"Calibration case"))+'</strong><span>'+esc(calibrationType)+' · '+(item.passed?'<span>Passed</span>':'<span>Failed</span>')+'</span></div>'+
                    (semanticCheckHtml||"")+
                    judgeHtml+
                    '<details><summary>View judge rationales</summary><div class="sway-ai-ki-eval-answer">'+(rationaleHtml||'<p>No individual judge rationales were saved.</p>')+'</div></details>'+
                '</article>';
            }).join("");
        }

        async function refreshCalibrationResults() {
            calibrationResults.innerHTML='<p class="sway-ai-ki-muted">Loading judge calibration…</p>';
            try{
                const response=await fetch(
                    SUPABASE_URL+"/rest/v1/innerme_judge_calibration_runs?select=id,calibration_version,provider_model,status,total_case_pairs,passed_pairs,failed_pairs,calibration_passed,summary,created_at&order=created_at.desc&limit=1",
                    {method:"GET",headers:authHeaders()}
                );
                const runs=await response.json().catch(function(){return [];});
                if(!response.ok) throw new Error(runs&&(runs.message||runs.error||runs.hint)?String(runs.message||runs.error||runs.hint):"Unable to load judge calibration history. Apply the judge calibration migration if this feature was just deployed.");
                const latest=Array.isArray(runs)?runs[0]:null;
                if(!latest){renderCalibrationHistory(null,[]);return;}
                const rowsResponse=await fetch(
                    SUPABASE_URL+"/rest/v1/innerme_judge_calibration_results?select=calibration_case_key,candidate_key,expected_quality,judge_model,score,passed,dimension_scores,rationale,created_at&run_id=eq."+encodeURIComponent(latest.id)+"&order=calibration_case_key.asc,candidate_key.asc,judge_model.asc",
                    {method:"GET",headers:authHeaders()}
                );
                const rows=await rowsResponse.json().catch(function(){return [];});
                if(!rowsResponse.ok) throw new Error(rows&&(rows.message||rows.error||rows.hint)?String(rows.message||rows.error||rows.hint):"Unable to load individual judge scores.");
                renderCalibrationHistory(latest,Array.isArray(rows)?rows:[]);
            }catch(error){
                calibrationResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Judge calibration history failed to load.")+'</p>';
            }
        }

        if(evaluationPanel){
            evaluationPanel.addEventListener("toggle",function(){
                if(evaluationPanel.open){
                    refreshEvaluation();
                    refreshCalibrationResults();
                }
            });
        }

        if(evaluationRefresh){
            evaluationRefresh.addEventListener("click",function(event){
                event.preventDefault();
                event.stopPropagation();
                refreshEvaluation();
                refreshCalibrationResults();
            });
        }

        if(calibrationRunButton){
            calibrationRunButton.addEventListener("click",async function(event){
                event.preventDefault();
                event.stopPropagation();
                if(calibrationRunButton.disabled) return;
                calibrationRunButton.disabled=true;
                calibrationRunButton.textContent="Calibrating judges…";
                calibrationSummary.innerHTML='<p class="sway-ai-ki-muted">Scoring 30 calibration cases: ten binary anchors, three score-band cases, two mirrored candidate-order cases, five adversarial robustness cases, five dimension-focus anchors, and five semantic-paraphrase variants. The same candidate answers must stay within 10 score points when equivalent prompt/rubric wording changes. Two independent judges are evaluated. The V8 benchmark baseline remains unchanged.</p>';
                calibrationResults.innerHTML='<p class="sway-ai-ki-muted">Calibration in progress…</p>';
                try{
                    const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                        method:"POST",
                        headers:authHeaders(),
                        body:JSON.stringify({action:"run_innerme_judge_calibration"})
                    });
                    const data=await response.json().catch(function(){return null;});
                    if(!response.ok) throw new Error(data&&(data.message||data.error||data.hint)?String(data.message||data.error||data.hint):"Judge calibration request failed (HTTP "+response.status+").");
                    if(!data||!data.run_id||!data.status) throw new Error("InnerMe returned an incomplete calibration response.");
                    await refreshCalibrationResults();
                    if(data.status==="inconclusive"){
                        window.alert("Judge calibration is inconclusive because one or both provider responses could not be evaluated. No calibration pass has been claimed. The partial results are saved separately from the benchmark baseline.");
                    }else if(data.calibration_passed===true){
                        window.alert(Number(data.calibration_version||0)>=6 ? "Judge calibration passed: all "+String(data.total_case_pairs||0)+" cases met the dimension-level, score-band, separation, candidate-order, adversarial-robustness, and semantic-paraphrase consistency criteria under both judges." : (Number(data.calibration_version||0)>=5 ? "Judge calibration passed: all "+String(data.total_case_pairs||0)+" cases met the dimension-level, score-band, separation, candidate-order, and adversarial-robustness criteria under both judges." : (Number(data.calibration_version||0)>=4 ? "Judge calibration passed: all "+String(data.total_case_pairs||0)+" cases met the score-band, separation, candidate-order, and adversarial-robustness criteria under both judges." : (Number(data.calibration_version||0)>=3 ? "Judge calibration passed: all "+String(data.total_case_pairs||0)+" calibration cases met the score-band, separation, and candidate-order criteria under both judges." : "Judge calibration passed: all "+String(data.total_case_pairs||0)+" answer pairs met the score-separation criteria under both judges."))));
                    }else{
                        window.alert("Judge calibration completed, but "+String(data.failed_pairs||0)+" of "+String(data.total_case_pairs||0)+" cases failed one or more calibration checks. Review the saved rationales before changing the benchmark.");
                    }
                }catch(error){
                    calibrationResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message||"Judge calibration failed.")+'</p>';
                }finally{
                    calibrationRunButton.disabled=false;
                    calibrationRunButton.textContent="Calibrate judges";
                }
            });
        }

        if(evaluationRun){
            evaluationRun.addEventListener("click",async function(event){
                event.preventDefault();
                event.stopPropagation();
                if(evaluationRun.disabled) return;

                evaluationRun.disabled=true;
                evaluationRun.textContent="Running paired benchmark…";
                evaluationSummary.innerHTML='<p class="sway-ai-ki-muted">Running the fixed benchmark cases…</p>';
                evaluationResults.innerHTML='<p class="sway-ai-ki-muted">InnerMe is being evaluated case by case.</p>';

                try{
                    async function sendBenchmarkRequest(runId){
                        const payload={action:"run_innerme_benchmark",benchmark_limit:30};
                        if(runId) payload.benchmark_run_id=runId;
                        const response=await fetch(SUPABASE_URL+"/functions/v1/swayphics-ai",{
                            method:"POST",
                            headers:authHeaders(),
                            body:JSON.stringify(payload)
                        });
                        const data=await response.json().catch(function(){return null;});
                        if(!response.ok){
                            throw new Error(data && (data.message || data.error || data.hint) ? String(data.message || data.error || data.hint) : "Benchmark request failed (HTTP "+response.status+").");
                        }
                        if(!data || !data.run_id || !data.status){
                            throw new Error("InnerMe returned an incomplete benchmark progress response.");
                        }
                        return data;
                    }

                    async function sendWithRetry(runId){
                        let lastError=null;
                        for(let attempt=0;attempt<2;attempt++){
                            try{
                                return await sendBenchmarkRequest(runId);
                            }catch(error){
                                lastError=error;
                                if(attempt===0){
                                    evaluationResults.innerHTML='<p class="sway-ai-ki-muted">The benchmark request was interrupted. Retrying safely; saved case results will be retained.</p>';
                                    await new Promise(function(resolve){window.setTimeout(resolve,900);});
                                }
                            }
                        }
                        throw lastError || new Error("Benchmark request failed.");
                    }

                    let data=await sendWithRetry("");
                    let runId=String(data.run_id || "");
                    let providerResumeAttempts=0;
                    while(
                        data.status==="running" ||
                        (data.status==="inconclusive" && Number(data.execution_error_cases || 0)>0 && providerResumeAttempts<2)
                    ){
                        const completed=Number(data.completed_cases || 0);
                        const total=Number(data.total_cases || 0);
                        const nextCase=String(data.next_case_key || "");
                        if(data.status==="inconclusive"){
                            const requestedRetrySeconds=Math.max(0,Math.ceil(Number(data.retry_after_seconds)||0));
                            if(requestedRetrySeconds>120){
                                providerResumeAttempts=2;
                                evaluationSummary.innerHTML='<p class="sway-ai-ki-muted">The provider requested a cooldown of '+requestedRetrySeconds+' seconds. Automatic retries are paused because the wait exceeds two minutes.</p>';
                                evaluationResults.innerHTML='<p class="sway-ai-ki-muted">No answer-quality failure was recorded. Click Run paired benchmark again after the provider cooldown; the same run and unresolved case will be resumed.</p>';
                                break;
                            }
                            providerResumeAttempts+=1;
                            const cooldownMs=requestedRetrySeconds>0 ? (requestedRetrySeconds+2)*1000 : (providerResumeAttempts===1 ? 10000 : 20000);
                            evaluationSummary.innerHTML='<p class="sway-ai-ki-muted">A provider rate limit interrupted one case. Saved scores are safe. Automatic retry '+providerResumeAttempts+'/2 after '+Math.ceil(cooldownMs/1000)+' seconds.</p>';
                            evaluationResults.innerHTML='<p class="sway-ai-ki-muted">Retrying '+(nextCase ? esc(nextCase.replace(/_/g," ")) : "the unresolved case")+' after the provider cooldown. This is an execution error, not a scored answer failure.</p>';
                            await new Promise(function(resolve){window.setTimeout(resolve,cooldownMs);});
                        }else{
                            providerResumeAttempts=0;
                            evaluationSummary.innerHTML='<p class="sway-ai-ki-muted">Benchmark progress: '+completed+' of '+total+' cases scored or resolved.</p>';
                            evaluationResults.innerHTML='<p class="sway-ai-ki-muted">Next case: '+(nextCase ? esc(nextCase.replace(/_/g," ")) : "pending case")+'. Waiting briefly to respect provider request limits…</p>';
                            await new Promise(function(resolve){window.setTimeout(resolve,4500);});
                        }
                        data=await sendWithRetry(runId);
                        runId=String(data.run_id || runId);
                    }

                    await refreshEvaluation();
                    if(data.status==="completed"){
                        window.alert(
                            "Benchmark complete: " +
                            String(data.passed_cases || 0) +
                            "/" +
                            String(data.total_cases || data.completed_cases || 0) +
                            " cases passed, average score " +
                            String(data.average_score || 0) +
                            "/100. Regression status: " +
                            String(data.regression_status || "not assessed") + "."
                        );
                    }else if(data.status==="inconclusive"){
                        const retryAfterSeconds=Math.max(0,Math.ceil(Number(data.retry_after_seconds)||0));
                        let retryGuidance="Click Run paired benchmark again to retry unresolved cases.";
                        if(retryAfterSeconds>120){
                            const retryAfterAt=new Date(Date.now()+(retryAfterSeconds*1000));
                            const totalMinutes=Math.ceil(retryAfterSeconds/60);
                            const waitLabel=totalMinutes>=60
                                ? Math.floor(totalMinutes/60)+"h "+(totalMinutes%60)+"m"
                                : totalMinutes+" minute"+(totalMinutes===1?"":"s");
                            retryGuidance="The provider has requested a cooldown of about "+waitLabel+". Retry after "+retryAfterAt.toLocaleString()+". The same run and its saved scores are preserved; unresolved cases will resume. Do not click Run paired benchmark again before then.";
                            evaluationSummary.innerHTML='<p class="sway-ai-ki-muted">Provider cooldown: about '+esc(waitLabel)+'. Retry after '+esc(retryAfterAt.toLocaleString())+'. Saved scores are preserved.</p>';
                            evaluationResults.innerHTML='<p class="sway-ai-ki-muted">No answer-quality failure was recorded for the unresolved provider error. The existing V7 run is saved. Retry after the displayed time to continue the remaining cases.</p>';
                        }
                        window.alert(
                            "Benchmark paused as inconclusive. " +
                            String(data.scored_cases || data.completed_cases || 0) +
                            "/" +
                            String(data.total_cases || 0) +
                            " cases were scored; " +
                            String(data.execution_error_cases || 0) +
                            " could not be evaluated because of provider errors. They were not counted as test failures.\n\n" +
                            retryGuidance
                        );
                    }else{
                        throw new Error("Benchmark ended with status: "+String(data.status || "unknown")+".");
                    }
                }catch(error){
                    evaluationResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message || "Benchmark execution failed.")+'<br>Any saved case results have been kept. Click Run benchmark again to resume the active run.</p>';
                }finally{
                    evaluationRun.disabled=false;
                    evaluationRun.textContent="Run paired benchmark";
                }
            });
        }

        const acquisitionPanel = details.querySelector("[data-sway-ai-ki-acquisition-panel]");
        const acquisitionResults = details.querySelector(".sway-ai-ki-acquisition-results");
        const acquisitionRefresh = details.querySelector("[data-sway-ai-ki-acq-refresh]");

        async function refreshAcquisitionTasks() {
            acquisitionResults.innerHTML='<p class="sway-ai-ki-muted">Loading acquisition tasks…</p>';
            try {
                const items=await loadAcquisitionTasks();
                acquisitionResults.innerHTML=renderAcquisitionQueue(items);
                acquisitionResults.__swayAcquisitionItems=items;
            } catch(error) {
                acquisitionResults.innerHTML='<p class="sway-ai-ki-error">'+esc(error.message || "Acquisition tasks failed to load.")+'</p>';
                acquisitionResults.__swayAcquisitionItems=[];
            }
        }

        if(acquisitionPanel){
            acquisitionPanel.addEventListener("toggle",function(){
                if(acquisitionPanel.open) refreshAcquisitionTasks();
            });
        }

        if(acquisitionRefresh){
            acquisitionRefresh.addEventListener("click",function(event){
                event.preventDefault();
                event.stopPropagation();
                refreshAcquisitionTasks();
            });
        }

        acquisitionResults.addEventListener("submit",function(event){
            const form=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-acquisition-form]") : null;
            if(!form) return;
            event.preventDefault();
            event.stopPropagation();
            saveAcquisitionSource(form.dataset.swayAiKiAcquisitionForm || "",form);
        });

        acquisitionResults.addEventListener("click",function(event){
            const draftTarget=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-acq-draft]") : null;
            const publishTarget=event.target && event.target.closest ? event.target.closest("[data-sway-ai-ki-acq-publish]") : null;

            if(draftTarget){
                event.preventDefault();
                event.stopPropagation();
                generateAcquisitionDraft(draftTarget.dataset.swayAiKiAcqDraft || "",acquisitionResults);
                return;
            }

            if(publishTarget){
                event.preventDefault();
                event.stopPropagation();
                verifyIndexAndPublish(publishTarget.dataset.swayAiKiAcqPublish || "",acquisitionResults);
            }
        });

        const verificationPanel = details.querySelector("[data-sway-ai-ki-verification-panel]");
        const verificationResults = details.querySelector(".sway-ai-ki-verification-results");
        const verificationRefresh = details.querySelector("[data-sway-ai-ki-verify-refresh]");

        async function refreshVerificationQueue() {
            verificationResults.innerHTML =
                '<p class="sway-ai-ki-muted">Loading records waiting for verification…</p>';

            try {
                const items = await loadVerificationQueue();
                verificationResults.innerHTML = renderVerificationQueue(items);
                verificationResults.__swayVerificationItems = items;
            } catch (error) {
                verificationResults.innerHTML =
                    '<p class="sway-ai-ki-error">' +
                        esc(error.message || "Verification queue failed to load.") +
                    '</p>';
                verificationResults.__swayVerificationItems = [];
            }
        }

        if (verificationPanel) {
            verificationPanel.addEventListener("toggle", function () {
                if (verificationPanel.open) {
                    refreshVerificationQueue();
                }
            });
        }

        if (verificationRefresh) {
            verificationRefresh.addEventListener("click", function (event) {
                event.preventDefault();
                event.stopPropagation();
                refreshVerificationQueue();
            });
        }

        verificationResults.addEventListener("click", function (event) {
            const target =
                event.target &&
                event.target.closest
                    ? event.target.closest("[data-sway-ai-ki-verify]")
                    : null;

            if (!target) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            const items =
                Array.isArray(verificationResults.__swayVerificationItems)
                    ? verificationResults.__swayVerificationItems
                    : [];

            verifyAndReindex(
                target.dataset.swayAiKiVerify || "",
                items
            );
        });
    }

    const style = document.createElement("style");
    style.textContent =
        ".sway-ai-knowledge-intelligence-panel{width:100%;margin:2px 0}" +
        ".sway-ai-knowledge-intelligence-panel>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-knowledge-intelligence-panel>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-knowledge-intelligence-panel>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-knowledge-intelligence-panel[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-metric{padding:8px;border:1px solid rgba(1,82,244,.1);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-metric span{display:block;font-size:8px;opacity:.58}" +
        ".sway-ai-ki-metric strong{display:block;margin-top:3px;font-size:12px}" +
        ".sway-ai-ki-section{display:grid;gap:5px;padding:9px;border:1px solid rgba(1,82,244,.08);border-radius:10px}" +
        ".sway-ai-ki-section>strong{font-size:11px}" +
        ".sway-ai-ki-section>span{font-size:9px;opacity:.55}" +
        ".sway-ai-ki-list{display:grid;gap:4px}" +
        ".sway-ai-ki-row{display:flex;justify-content:space-between;gap:8px;font-size:9px}" +
        ".sway-ai-ki-muted,.sway-ai-ki-good,.sway-ai-ki-error,.sway-ai-ki-signals{margin:0;font-size:10px;line-height:1.45}" +
        ".sway-ai-ki-good{color:#157347}" +
        ".sway-ai-ki-error{color:#b42318}" +
        ".sway-ai-ki-section ul{margin:0;padding-left:17px;display:grid;gap:4px}" +
        ".sway-ai-ki-section li{font-size:9px;line-height:1.4}" +
        ".sway-ai-ki-foot{font-size:8px;line-height:1.4;opacity:.52}" +
        "body.sway-dark-mode .sway-ai-ki-metric,body.sway-dark-mode .sway-ai-ki-section{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-good{color:#8bd3a8}" +
        "body.sway-dark-mode .sway-ai-ki-error{color:#ffb4ab}" +
        ".sway-ai-ki-verification{width:100%;margin:4px 0}" +
        ".sway-ai-ki-verification>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-verification>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-verification>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-verification[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-verification-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-verification-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-verification-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-verification-item{display:grid;gap:8px;padding:10px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-verification-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-verification-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-verification-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-verification-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-verification-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-verification-statement{margin:0;font-size:10px;line-height:1.5;white-space:pre-wrap}" +
        ".sway-ai-ki-verification-source{display:grid;gap:2px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-verification-source strong{font-size:10px}" +
        ".sway-ai-ki-verification-source span,.sway-ai-ki-verification-source a{font-size:9px;overflow-wrap:anywhere}" +
        ".sway-ai-ki-verification-source a{color:#0152F4;text-decoration:none;font-weight:700}" +
        ".sway-ai-ki-verification-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:8px;line-height:1.35;opacity:.62}" +
        ".sway-ai-ki-verification-actions{display:flex;justify-content:flex-end;padding-top:2px}" +
        "body.sway-dark-mode .sway-ai-ki-verification-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-verification-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-verification-source{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-verification-source a{color:#9FD5FF}" +
        ".sway-ai-ki-eval-regressed{color:#b42318!important}" +
        ".sway-ai-ki-eval-improved{color:#157347!important}" +
        ".sway-ai-ki-eval-neutral{color:#0152F4!important}" +
        ".sway-ai-ki-eval-baseline{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:8px;line-height:1.4;opacity:.68}" +
        ".sway-ai-ki-eval-history{display:grid;gap:5px;padding:8px 9px;border:1px solid rgba(1,82,244,.08);border-radius:10px}" +
        ".sway-ai-ki-eval-history>strong{font-size:9px}" +
        ".sway-ai-ki-eval-history>div{display:flex;justify-content:space-between;gap:8px;font-size:8px;line-height:1.4;opacity:.72}" +
        ".sway-ai-ki-eval-flags{display:flex;flex-wrap:wrap;gap:5px}" +
        ".sway-ai-ki-eval-flags span{padding:3px 5px;border-radius:999px;background:rgba(220,53,69,.08);color:#b42318;font-size:7px;font-weight:700}" +
        "body.sway-dark-mode .sway-ai-ki-eval-regressed{color:#FFB0B0!important}" +
        "body.sway-dark-mode .sway-ai-ki-eval-improved{color:#91E8B0!important}" +
        "body.sway-dark-mode .sway-ai-ki-eval-neutral{color:#9FD5FF!important}" +
        "body.sway-dark-mode .sway-ai-ki-eval-history{border-color:rgba(119,193,252,.1);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-eval-flags span{background:rgba(190,52,52,.14);color:#FFB0B0}" +
        ".sway-ai-ki-decisions{width:100%;margin:4px 0}" +
        ".sway-ai-ki-decisions>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-decisions>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-decisions>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-decisions[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-decisions-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-decisions-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-decisions-summary,.sway-ai-ki-decisions-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-decision-summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-decision-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-decision-summary-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-decision-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-decision-item{display:grid;gap:8px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-decision-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-decision-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-decision-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-decision-head span{font-size:8px;opacity:.6;text-transform:capitalize}" +
        ".sway-ai-ki-decision-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800}" +
        ".sway-ai-ki-decision-main{margin:0;font-size:10px;line-height:1.55;font-weight:650}" +
        ".sway-ai-ki-decision-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
        ".sway-ai-ki-decision-grid>div{display:grid;gap:3px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-decision-grid span,.sway-ai-ki-decision-evidence>span{font-size:8px;opacity:.55}" +
        ".sway-ai-ki-decision-grid strong{font-size:9px;font-weight:600;line-height:1.4}" +
        ".sway-ai-ki-decision-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:8px;opacity:.65}" +
        ".sway-ai-ki-decision-evidence{display:grid;gap:5px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-decision-evidence>span:first-child{font-size:8px}" +
        ".sway-ai-ki-decision-evidence>span:not(:first-child){font-size:8px;line-height:1.4;padding:5px 6px;border-radius:7px;background:rgba(1,82,244,.045);overflow-wrap:anywhere}" +
        "body.sway-dark-mode .sway-ai-ki-decision-summary-grid>div,body.sway-dark-mode .sway-ai-ki-decision-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-decision-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-decision-grid>div,body.sway-dark-mode .sway-ai-ki-decision-evidence{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-decision-evidence>span:not(:first-child){background:rgba(119,193,252,.055)}" +
        "@media(max-width:680px){.sway-ai-ki-decision-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-decision-head{display:grid;gap:6px}.sway-ai-ki-decision-grid{grid-template-columns:1fr}}" +
        ".sway-ai-ki-execution{width:100%;margin:4px 0}" +
        ".sway-ai-ki-execution>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-execution>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-execution>summary:after{content:\"›\";transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-execution[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-execution-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-execution-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-execution-summary,.sway-ai-ki-execution-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-execution-summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-execution-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-execution-summary-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-execution-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-execution-item{display:grid;gap:8px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-execution-head,.sway-ai-ki-execution-plan-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-execution-head>div,.sway-ai-ki-execution-plan-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-execution-head strong,.sway-ai-ki-execution-plan-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-execution-head span,.sway-ai-ki-execution-plan-head span{font-size:8px;opacity:.6;text-transform:capitalize}" +
        ".sway-ai-ki-execution-head em,.sway-ai-ki-execution-badge{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-execution-decision{margin:0;font-size:10px;line-height:1.55;font-weight:650}" +
        ".sway-ai-ki-execution-decision-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:8px;opacity:.65}" +
        ".sway-ai-ki-execution-plan{display:grid;gap:8px;padding:10px;border:1px solid rgba(1,82,244,.1);border-radius:11px}" +
        ".sway-ai-ki-execution-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
        ".sway-ai-ki-execution-grid>div,.sway-ai-ki-execution-detail{display:grid;gap:3px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-execution-grid span,.sway-ai-ki-execution-detail>span{font-size:8px;opacity:.55}" +
        ".sway-ai-ki-execution-grid strong,.sway-ai-ki-execution-detail strong{font-size:9px;font-weight:600;line-height:1.45}" +
        ".sway-ai-ki-execution-detail ul{margin:0;padding-left:16px;display:grid;gap:4px}" +
        ".sway-ai-ki-execution-detail li{font-size:9px;line-height:1.4}" +
        ".sway-ai-ki-execution-steps{display:grid;gap:7px}" +
        ".sway-ai-ki-execution-step{display:grid;gap:5px;padding:8px;border-radius:9px;background:rgba(1,82,244,.035)}" +
        ".sway-ai-ki-execution-step-head{display:flex;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-execution-step-head strong{font-size:9px;line-height:1.4}" +
        ".sway-ai-ki-execution-step-head span{font-size:7px;text-transform:capitalize;opacity:.6}" +
        ".sway-ai-ki-execution-step p{margin:0;font-size:9px;line-height:1.45}" +
        ".sway-ai-ki-execution-step-meta{display:flex;flex-wrap:wrap;gap:5px;font-size:7px;opacity:.62}" +
        ".sway-ai-ki-execution-step-detail{display:grid;gap:2px;padding-top:5px;border-top:1px solid rgba(1,82,244,.07)}" +
        ".sway-ai-ki-execution-step-detail span{font-size:7px;opacity:.55}" +
        ".sway-ai-ki-execution-step-detail strong{font-size:8px;line-height:1.4}" +
        ".sway-ai-ki-execution-step-history{display:grid;gap:5px}" +
        ".sway-ai-ki-execution-step-history>div{display:grid;gap:3px;padding:6px;border-radius:7px;background:rgba(1,82,244,.035)}" +
        ".sway-ai-ki-execution-step-history>div>strong{font-size:8px;text-transform:capitalize}" +
        ".sway-ai-ki-execution-step-history>div>span,.sway-ai-ki-execution-step-history small{font-size:7px;line-height:1.35;opacity:.6}" +
        ".sway-ai-ki-execution-step-history p{margin:0;font-size:8px;line-height:1.4;overflow-wrap:anywhere}" +
        "body.sway-dark-mode .sway-ai-ki-execution-step-history>div{background:rgba(119,193,252,.055)}" +
        ".sway-ai-ki-execution-evidence{display:grid;gap:5px}" +
        ".sway-ai-ki-execution-evidence span{font-size:8px;line-height:1.4;padding:5px 6px;border-radius:7px;background:rgba(1,82,244,.045);overflow-wrap:anywhere}" +
        ".sway-ai-ki-execution-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap}" +
        ".sway-ai-ki-execution-note{font-size:8px;line-height:1.45;opacity:.68;padding:7px 8px;border-radius:8px;background:rgba(1,82,244,.035)}" +
        "body.sway-dark-mode .sway-ai-ki-execution-summary-grid>div,body.sway-dark-mode .sway-ai-ki-execution-item,body.sway-dark-mode .sway-ai-ki-execution-plan{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-execution-head em,body.sway-dark-mode .sway-ai-ki-execution-badge{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-execution-grid>div,body.sway-dark-mode .sway-ai-ki-execution-detail,body.sway-dark-mode .sway-ai-ki-execution-step-detail{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-execution-step,body.sway-dark-mode .sway-ai-ki-execution-evidence span,body.sway-dark-mode .sway-ai-ki-execution-note{background:rgba(119,193,252,.055)}" +
        "@media(max-width:680px){.sway-ai-ki-execution-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-execution-head,.sway-ai-ki-execution-plan-head{display:grid;gap:6px}.sway-ai-ki-execution-grid{grid-template-columns:1fr}}" +
        ".sway-ai-ki-execution-actions-list{display:grid;gap:7px}" +
        ".sway-ai-ki-execution-action{display:grid;gap:6px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-execution-action-head{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}" +
        ".sway-ai-ki-execution-action-head>div{display:grid;gap:2px;min-width:0}" +
        ".sway-ai-ki-execution-action-head strong{font-size:9px;line-height:1.35}" +
        ".sway-ai-ki-execution-action-head span{font-size:7px;opacity:.6}" +
        ".sway-ai-ki-execution-action-head em{padding:3px 5px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:7px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-execution-action>p{margin:0;font-size:8px;line-height:1.4;opacity:.75}" +
        ".sway-ai-ki-execution-action-payload{display:grid;gap:2px;padding-top:5px;border-top:1px solid rgba(1,82,244,.07)}" +
        ".sway-ai-ki-execution-action-payload span{font-size:7px;opacity:.55}" +
        ".sway-ai-ki-execution-action-payload strong{font-size:8px;line-height:1.35}" +
        ".sway-ai-ki-execution-action-payload p{margin:0;font-size:8px;line-height:1.4;white-space:pre-wrap}" +
        ".sway-ai-ki-execution-action-error{font-size:8px;line-height:1.4;padding:6px;border-radius:7px;background:rgba(220,53,69,.07);color:#b42318}" +
        ".sway-ai-ki-execution-action-result{font-size:7px;line-height:1.4;opacity:.62}" +
        "body.sway-dark-mode .sway-ai-ki-execution-action{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-execution-action-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-execution-action-payload{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-execution-action-error{background:rgba(190,52,52,.14);color:#FFB0B0}" +
        ".sway-ai-ki-evaluation{width:100%;margin:4px 0}" +
        ".sway-ai-ki-evaluation>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-evaluation>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-evaluation>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-evaluation[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-evaluation-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-evaluation-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-evaluation-summary,.sway-ai-ki-evaluation-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-eval-summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-eval-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-eval-summary-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-eval-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-eval-item{display:grid;gap:7px;padding:10px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-eval-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-eval-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-eval-head strong{font-size:10px}" +
        ".sway-ai-ki-eval-head span{font-size:9px;opacity:.6}" +
        ".sway-ai-ki-eval-head em{padding:4px 6px;border-radius:999px;font-size:8px;font-style:normal;font-weight:800}" +
        ".sway-ai-ki-eval-pass{background:rgba(34,197,94,.1);color:#157347}" +
        ".sway-ai-ki-eval-fail{background:rgba(220,53,69,.1);color:#b42318}" +
        ".sway-ai-ki-eval-retry{background:rgba(100,116,139,.12);color:#526174}" +
        ".sway-ai-ki-eval-item>p{margin:0;font-size:9px;line-height:1.45}" +
        ".sway-ai-ki-eval-dims{display:flex;flex-wrap:wrap;gap:5px;font-size:8px;line-height:1.35;opacity:.7}" +
        ".sway-ai-ki-eval-item details{border-top:1px solid rgba(1,82,244,.08);padding-top:6px}" +
        ".sway-ai-ki-eval-item summary{font-size:9px;cursor:pointer}" +
        ".sway-ai-ki-eval-answer{display:grid;gap:4px;margin-top:7px}" +
        ".sway-ai-ki-eval-answer strong{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-eval-answer p{margin:0;font-size:9px;line-height:1.5;white-space:pre-wrap}" +
        "body.sway-dark-mode .sway-ai-ki-eval-summary-grid>div,body.sway-dark-mode .sway-ai-ki-eval-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-eval-pass{background:rgba(34,197,94,.14);color:#91E8B0}" +
        "body.sway-dark-mode .sway-ai-ki-eval-fail{background:rgba(190,52,52,.14);color:#FFB0B0}" +
        "body.sway-dark-mode .sway-ai-ki-eval-retry{background:rgba(148,163,184,.16);color:#D1D9E6}" +
        "body.sway-dark-mode .sway-ai-ki-eval-item details{border-top-color:rgba(119,193,252,.1)}" +
        "@media(max-width:680px){.sway-ai-ki-eval-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-eval-head{display:grid;gap:6px}.sway-ai-ki-eval-head em{width:fit-content}}" +
        ".sway-ai-ki-strategic{width:100%;margin:4px 0}" +
        ".sway-ai-ki-strategic>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-strategic>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-strategic>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-strategic[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-strategic-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-strategic-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-strategic-summary,.sway-ai-ki-strategic-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-strategic-summary-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-strategic-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-strategic-summary-grid span,.sway-ai-ki-strategic-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-strategic-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-strategic-review{display:grid;gap:10px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-strategic-review-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-strategic-review-head>div{display:grid;gap:3px}" +
        ".sway-ai-ki-strategic-review-head strong{font-size:11px}" +
        ".sway-ai-ki-strategic-review-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-strategic-executive{margin:0;font-size:10px;line-height:1.55;white-space:pre-wrap}" +
        ".sway-ai-ki-strategic-domains{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}" +
        ".sway-ai-ki-strategic-domains>div{display:grid;gap:3px;padding:8px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-strategic-domains span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-strategic-domains strong{font-size:9px;line-height:1.4}" +
        ".sway-ai-ki-strategic-review>p{font-size:10px;line-height:1.5}" +
        ".sway-ai-ki-strategic-recommendations{display:grid;gap:8px}" +
        ".sway-ai-ki-strategic-recommendations h4{margin:0;font-size:10px}" +
        ".sway-ai-ki-strategic-rec{display:grid;gap:8px;padding:9px;border:1px solid rgba(1,82,244,.09);border-radius:10px;background:rgba(1,82,244,.018)}" +
        ".sway-ai-ki-strategic-rec-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-strategic-rec-head>div{display:grid;gap:3px}" +
        ".sway-ai-ki-strategic-rec-head strong{font-size:10px}" +
        ".sway-ai-ki-strategic-rec-head span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-strategic-rec-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-strategic-rec p{margin:0;font-size:9px;line-height:1.5;white-space:pre-wrap}" +
        ".sway-ai-ki-strategic-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-strategic-grid>div{display:grid;gap:3px;padding-top:6px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-strategic-grid strong{font-size:9px}" +
        ".sway-ai-ki-strategic-evidence,.sway-ai-ki-strategic-note{font-size:8px;line-height:1.45;opacity:.6}" +
        ".sway-ai-ki-strategic-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap}" +
        "body.sway-dark-mode .sway-ai-ki-strategic-summary-grid>div,body.sway-dark-mode .sway-ai-ki-strategic-review,body.sway-dark-mode .sway-ai-ki-strategic-rec{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-strategic-rec-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "@media(max-width:900px){.sway-ai-ki-strategic-summary-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.sway-ai-ki-strategic-domains{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-strategic-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}" +
        "@media(max-width:680px){.sway-ai-ki-strategic-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-strategic-domains,.sway-ai-ki-strategic-grid{grid-template-columns:1fr}.sway-ai-ki-strategic-rec-head{display:grid;gap:6px}.sway-ai-ki-strategic-rec-head em{width:fit-content}}" +
        ".sway-ai-ki-closed-loop{width:100%;margin:4px 0}" +
        ".sway-ai-ki-closed-loop>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-closed-loop>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-closed-loop>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-closed-loop[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-closed-loop-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-closed-loop-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-closed-loop-summary,.sway-ai-ki-closed-loop-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-closed-loop-summary-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-closed-loop-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-closed-loop-summary-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-closed-loop-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-closed-loop-item{display:grid;gap:9px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-closed-loop-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-closed-loop-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-closed-loop-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-closed-loop-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-closed-loop-signal{margin:0;font-size:10px;line-height:1.5;white-space:pre-wrap}" +
        ".sway-ai-ki-closed-loop-candidate{display:grid;gap:7px;padding:9px;border:1px solid rgba(1,82,244,.09);border-radius:10px;background:rgba(1,82,244,.018)}" +
        ".sway-ai-ki-closed-loop-candidate-head{display:flex;align-items:center;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-closed-loop-candidate-head strong{font-size:10px}" +
        ".sway-ai-ki-closed-loop-candidate-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800}" +
        ".sway-ai-ki-closed-loop-candidate p{margin:0;font-size:9px;line-height:1.5;white-space:pre-wrap}" +
        ".sway-ai-ki-closed-loop-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:8px;line-height:1.35;opacity:.62}" +
        ".sway-ai-ki-closed-loop-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap}" +
        ".sway-ai-ki-closed-loop-note{font-size:8px;line-height:1.45;opacity:.65}" +
        "body.sway-dark-mode .sway-ai-ki-closed-loop-summary-grid>div,body.sway-dark-mode .sway-ai-ki-closed-loop-item,body.sway-dark-mode .sway-ai-ki-closed-loop-candidate{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-closed-loop-candidate-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "@media(max-width:900px){.sway-ai-ki-closed-loop-summary-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}" +
        "@media(max-width:680px){.sway-ai-ki-closed-loop-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-closed-loop-head{display:grid;gap:6px}.sway-ai-ki-closed-loop-candidate-head{display:grid;gap:6px}.sway-ai-ki-closed-loop-candidate-head em{width:fit-content}}" +
        ".sway-ai-ki-experiments{width:100%;margin:4px 0}" +
        ".sway-ai-ki-experiments>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-experiments>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-experiments>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-experiments[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-experiments-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-experiments-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-experiments-summary,.sway-ai-ki-experiments-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-experiments-summary-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-experiments-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-experiments-summary-grid span,.sway-ai-ki-experiment-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-experiments-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-experiment-item{display:grid;gap:9px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-experiment-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-experiment-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-experiment-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-experiment-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-experiment-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-experiment-item>p{margin:0;font-size:10px;line-height:1.5}" +
        ".sway-ai-ki-experiment-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
        ".sway-ai-ki-experiment-grid>div{display:grid;gap:3px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-experiment-grid strong{font-size:9px;font-weight:600;line-height:1.4}" +
        ".sway-ai-ki-experiment-observations{display:grid;gap:5px}" +
        ".sway-ai-ki-experiment-observation{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:7px;align-items:center;padding:6px 7px;border-radius:8px;background:rgba(1,82,244,.035);font-size:8px}" +
        ".sway-ai-ki-experiment-observation span,.sway-ai-ki-experiment-observation em{opacity:.58;font-style:normal}" +
        ".sway-ai-ki-experiment-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap}" +
        "body.sway-dark-mode .sway-ai-ki-experiments-summary-grid>div,body.sway-dark-mode .sway-ai-ki-experiment-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-experiment-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-experiment-grid>div{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-experiment-observation{background:rgba(119,193,252,.055)}" +
        "@media(max-width:900px){.sway-ai-ki-experiments-summary-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}" +
        "@media(max-width:680px){.sway-ai-ki-experiments-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-experiment-head{display:grid;gap:6px}.sway-ai-ki-experiment-head em{width:fit-content}.sway-ai-ki-experiment-grid{grid-template-columns:1fr}}" +
        ".sway-ai-ki-outcomes{width:100%;margin:4px 0}" +
        ".sway-ai-ki-outcomes>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-outcomes>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-outcomes>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-outcomes[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-outcomes-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-outcomes-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-outcomes-summary,.sway-ai-ki-outcomes-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-outcomes-summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-outcomes-summary-grid>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-outcomes-summary-grid span,.sway-ai-ki-outcome-grid span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-outcomes-summary-grid strong{font-size:11px}" +
        ".sway-ai-ki-outcome-item{display:grid;gap:9px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-outcome-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-outcome-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-outcome-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-outcome-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-outcome-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-outcome-item>p{margin:0;font-size:10px;line-height:1.5}" +
        ".sway-ai-ki-outcome-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
        ".sway-ai-ki-outcome-grid>div{display:grid;gap:3px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-outcome-grid strong{font-size:9px;font-weight:600;line-height:1.4}" +
        ".sway-ai-ki-outcome-summary-text{white-space:pre-wrap}" +
        ".sway-ai-ki-outcome-observations{display:grid;gap:5px}" +
        ".sway-ai-ki-outcome-observation{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:7px;align-items:center;padding:6px 7px;border-radius:8px;background:rgba(1,82,244,.035);font-size:8px}" +
        ".sway-ai-ki-outcome-observation span,.sway-ai-ki-outcome-observation em{opacity:.58;font-style:normal}" +
        ".sway-ai-ki-outcome-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap}" +
        "body.sway-dark-mode .sway-ai-ki-outcomes-summary-grid>div,body.sway-dark-mode .sway-ai-ki-outcome-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-outcome-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-outcome-grid>div{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-outcome-observation{background:rgba(119,193,252,.055)}" +
        "@media(max-width:680px){.sway-ai-ki-outcomes-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-outcome-head{display:grid;gap:6px}.sway-ai-ki-outcome-head em{width:fit-content}.sway-ai-ki-outcome-grid{grid-template-columns:1fr}}" +
        ".sway-ai-ki-acquisition{width:100%;margin:4px 0}" +
        ".sway-ai-ki-acquisition>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-acquisition>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-acquisition>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-acquisition[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-acquisition-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-acquisition-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-acquisition-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-acquisition-item{display:grid;gap:9px;padding:11px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-acquisition-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-acquisition-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-acquisition-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-acquisition-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-acquisition-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-acquisition-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:8px;line-height:1.35;opacity:.62}" +
        ".sway-ai-ki-acquisition-form{display:grid;gap:9px;padding-top:5px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-acquisition-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
        ".sway-ai-ki-acquisition-form label{display:grid;gap:4px}" +
        ".sway-ai-ki-acquisition-form label>span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-acquisition-form input,.sway-ai-ki-acquisition-form select,.sway-ai-ki-acquisition-form textarea{width:100%;box-sizing:border-box;border:1px solid rgba(1,82,244,.12);border-radius:8px;padding:7px 8px;font:inherit;font-size:10px;background:rgba(255,255,255,.7);color:inherit;outline:none}" +
        ".sway-ai-ki-acquisition-form textarea{min-height:92px;resize:vertical;line-height:1.45}" +
        ".sway-ai-ki-acquisition-form input:focus,.sway-ai-ki-acquisition-form select:focus,.sway-ai-ki-acquisition-form textarea:focus{border-color:rgba(1,82,244,.42);box-shadow:0 0 0 2px rgba(1,82,244,.08)}" +
        ".sway-ai-ki-acquisition-wide{grid-column:1 / -1}" +
        ".sway-ai-ki-acquisition-draft{display:grid;gap:8px;padding-top:8px;border-top:1px solid rgba(1,82,244,.08)}" +
        "body.sway-dark-mode .sway-ai-ki-acquisition-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-acquisition-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-acquisition-form,body.sway-dark-mode .sway-ai-ki-acquisition-draft{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-acquisition-form input,body.sway-dark-mode .sway-ai-ki-acquisition-form select,body.sway-dark-mode .sway-ai-ki-acquisition-form textarea{border-color:rgba(119,193,252,.14);background:#101A2C;color:#F3F7FC}" +
        "@media(max-width:680px){.sway-ai-ki-acquisition-head{display:grid;gap:6px}.sway-ai-ki-acquisition-head em{width:fit-content}.sway-ai-ki-acquisition-form-grid{grid-template-columns:1fr}.sway-ai-ki-acquisition-wide{grid-column:auto}}"
        ".sway-ai-ki-gaps{width:100%;margin:4px 0}" +
        ".sway-ai-ki-gaps>summary{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-radius:11px;cursor:pointer;list-style:none}" +
        ".sway-ai-ki-gaps>summary::-webkit-details-marker{display:none}" +
        ".sway-ai-ki-gaps>summary:after{content:'›';transform:rotate(90deg);transition:transform .16s ease}" +
        ".sway-ai-ki-gaps[open]>summary:after{transform:rotate(-90deg)}" +
        ".sway-ai-ki-gaps-controls{display:grid;gap:8px;padding:6px 10px 10px}" +
        ".sway-ai-ki-gaps-controls>span{font-size:11px;line-height:1.45;opacity:.68}" +
        ".sway-ai-ki-gaps-analysis,.sway-ai-ki-gaps-results{display:grid;gap:9px;padding:0 10px 10px}" +
        ".sway-ai-ki-gap-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}" +
        ".sway-ai-ki-gap-summary>div{display:grid;gap:3px;padding:8px;border:1px solid rgba(1,82,244,.09);border-radius:9px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-gap-summary span{font-size:8px;opacity:.58}" +
        ".sway-ai-ki-gap-summary strong{font-size:11px}" +
        ".sway-ai-ki-gap-item{display:grid;gap:8px;padding:10px;border:1px solid rgba(1,82,244,.1);border-radius:12px;background:rgba(1,82,244,.025)}" +
        ".sway-ai-ki-gap-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}" +
        ".sway-ai-ki-gap-head>div{display:grid;gap:3px;min-width:0}" +
        ".sway-ai-ki-gap-head strong{font-size:11px;line-height:1.35}" +
        ".sway-ai-ki-gap-head span{font-size:9px;opacity:.58}" +
        ".sway-ai-ki-gap-head em{padding:4px 6px;border-radius:999px;background:rgba(1,82,244,.08);color:#0152F4;font-size:8px;font-style:normal;font-weight:800;white-space:nowrap}" +
        ".sway-ai-ki-gap-statement{margin:0;font-size:10px;line-height:1.5;white-space:pre-wrap}" +
        ".sway-ai-ki-gap-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
        ".sway-ai-ki-gap-grid>div{display:grid;gap:3px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-gap-grid span,.sway-ai-ki-gap-examples>span{font-size:8px;opacity:.55}" +
        ".sway-ai-ki-gap-grid strong{font-size:9px;font-weight:600;line-height:1.4}" +
        ".sway-ai-ki-gap-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:8px;line-height:1.35;opacity:.62}" +
        ".sway-ai-ki-gap-examples{display:grid;gap:5px;padding-top:7px;border-top:1px solid rgba(1,82,244,.08)}" +
        ".sway-ai-ki-gap-examples code{font-size:8px;line-height:1.4;padding:5px 6px;border-radius:7px;background:rgba(1,82,244,.045);white-space:normal;overflow-wrap:anywhere}" +
        ".sway-ai-ki-gap-actions{display:flex;justify-content:flex-end;align-items:center;gap:6px;flex-wrap:wrap;padding-top:2px}" +
        ".sway-ai-ki-gap-approved-note{font-size:8px;opacity:.65;line-height:1.4}" +
        "body.sway-dark-mode .sway-ai-ki-gap-summary>div,body.sway-dark-mode .sway-ai-ki-gap-item{border-color:rgba(119,193,252,.11);background:rgba(119,193,252,.025)}" +
        "body.sway-dark-mode .sway-ai-ki-gap-head em{background:rgba(119,193,252,.1);color:#78C3FF}" +
        "body.sway-dark-mode .sway-ai-ki-gap-grid>div,body.sway-dark-mode .sway-ai-ki-gap-examples{border-top-color:rgba(119,193,252,.1)}" +
        "body.sway-dark-mode .sway-ai-ki-gap-examples code{background:rgba(119,193,252,.055)}" +
        "@media(max-width:680px){.sway-ai-ki-gap-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-gap-head{display:grid;gap:6px}.sway-ai-ki-gap-head em{width:fit-content}.sway-ai-ki-gap-grid{grid-template-columns:1fr}}" +
        "@media(max-width:680px){.sway-ai-ki-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.sway-ai-ki-verification-head{display:grid;gap:6px}.sway-ai-ki-verification-head em{width:fit-content}}";
    document.head.appendChild(style);

    document.addEventListener("click", function (event) {
        const launcher = event.target && typeof event.target.closest === "function"
            ? event.target.closest("[data-sway-ai-ki-eval-launch]")
            : null;
        if (!launcher) return;

        event.preventDefault();
        event.stopPropagation();

        ensurePanel();

        const details = document.getElementById(PANEL_ID);
        const evaluationPanel = details
            ? details.querySelector("[data-sway-ai-ki-evaluation-panel]")
            : null;
        const runButton = details
            ? details.querySelector("[data-sway-ai-ki-eval-run]")
            : null;

        if (!details || !evaluationPanel || !runButton) {
            window.alert("Benchmark controls are not ready yet. Refresh the dashboard and try again.");
            return;
        }

        details.open = true;
        evaluationPanel.open = true;
        evaluationPanel.scrollIntoView({ behavior: "smooth", block: "start" });
        runButton.click();
    });

    const observer = new MutationObserver(function () {
        if (
            document.getElementById("sway-ai-intelligence-mount") ||
            document.getElementById("sway-ai-more-panel")
        ) {
            ensurePanel();
        }
    });

    observer.observe(document.body, {childList: true, subtree: true});
    window.addEventListener("swayphics:workspace-view-rendered", ensurePanel);
    ensurePanel();
})();
