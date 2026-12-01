import { createClient } from "npm:@supabase/supabase-js@2";
import {
    CONSENT_VERSION,
    INSPECTION_VERSION,
    buildPageObservations,
    detectPlatform,
    isGoogleMapsUrl,
    mapInspectionFetchError,
    matchBusinessIdentity,
    normalisePublicUrl,
    sanitiseExcerpt
} from "../_shared/business-assessment-evidence.mjs";
import { createOpenSourceInspectionProvider } from "../_shared/business-assessment-open-source-provider.mjs";
import { buildInspectionSearchQueries } from "../_shared/business-assessment-inspection-queries.mjs";

declare const EdgeRuntime: {
    waitUntil(promise: Promise<unknown>): void;
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
// Provider activation is off by default. The review reference must identify the
// approved search-engine list, retention review and Swayphics-managed service configuration.
const OPEN_SOURCE_PROVIDER_ENABLED =
    Deno.env.get("BOF_OPEN_SOURCE_PROVIDER_ENABLED") === "true";
const OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE =
    Deno.env.get("BOF_OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE")?.trim() ?? "";
// Hard fail-closed: no real assessment identity, respondent data or submitted
// URL may be transmitted to an external search/fetch provider in this build.
// A future implementation needs a separately reviewed data path that does not
// send respondent assessment data to third-party providers.
const RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED = false;
const OPEN_SOURCE_PROVIDER_APPROVED =
    RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED &&
    OPEN_SOURCE_PROVIDER_ENABLED &&
    OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE.length >= 1 &&
    OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE.length <= 128;
const ALLOWED_ORIGINS = new Set([
    "https://swayphics.co.za",
    "https://www.swayphics.co.za"
]);
const MAX_BODY_BYTES = 8000;
const MAX_FETCH_URLS = 8;

type SourceType = "website" | "google_business_profile" | "social_profile";
type Candidate = {
    source_type: SourceType;
    platform: string | null;
    requested_url: string | null;
    source_url: string;
    source_title: string | null;
    search_snippet: string | null;
    search_request_id?: string | null;
};

function corsHeaders(origin = "") {
    const headers: Record<string, string> = {
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
    if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
    return headers;
}

function jsonResponse(payload: unknown, status: number, origin = "") {
    return Response.json(payload, {
        status,
        headers: {
            ...corsHeaders(origin),
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        }
    });
}

function isUuid(value: unknown): value is string {
    return typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function readJsonBody(request: Request) {
    const length = Number(request.headers.get("content-length") || 0);
    if (length > MAX_BODY_BYTES) {
        throw Object.assign(new Error("The inspection request is too large."), { status: 413 });
    }
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
        throw Object.assign(new Error("The inspection request is too large."), { status: 413 });
    }
    try {
        return JSON.parse(text);
    } catch {
        throw Object.assign(new Error("Send a valid JSON inspection request."), { status: 400 });
    }
}

function createServiceClient() {
    return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false }
    });
}

async function verifyAdmin(request: Request): Promise<string | null> {
    const authHeader = request.headers.get("authorization") || "";
    const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    if (!bearer || !ANON_KEY) return null;

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { Authorization: "Bearer " + bearer } }
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(bearer);
    if (userError || !userData?.user?.id) return null;

    const { data: isAdmin, error: adminError } = await userClient.rpc("is_swayphics_admin");
    return !adminError && isAdmin === true ? userData.user.id : null;
}

function createInspectionProvider() {
    return createOpenSourceInspectionProvider({
        searchBaseUrl: Deno.env.get("BOF_SEARCH_BASE_URL") ?? "",
        crawlBaseUrl: Deno.env.get("BOF_CRAWL_BASE_URL") ?? "",
        crawlApiToken: Deno.env.get("BOF_CRAWL_API_TOKEN") ?? "",
        cloudflareAccessClientId: Deno.env.get("BOF_CLOUDFLARE_ACCESS_CLIENT_ID") ?? "",
        cloudflareAccessClientSecret: Deno.env.get("BOF_CLOUDFLARE_ACCESS_CLIENT_SECRET") ?? ""
    });
}

function isSocialUrl(value: string) {
    return Boolean(detectPlatform(value));
}

function safePublicUrl(value: unknown) {
    if (typeof value !== "string" || !value.trim()) return null;
    try {
        return normalisePublicUrl(value);
    } catch {
        return null;
    }
}

function addCandidate(target: Candidate[], seen: Set<string>, item: Candidate) {
    let normalised: string | null = null;
    try { normalised = normalisePublicUrl(item.source_url); } catch { return; }
    if (!normalised || seen.has(normalised) || target.length >= MAX_FETCH_URLS) return;
    seen.add(normalised);
    target.push({ ...item, source_url: normalised });
}

async function discoverCandidates(assessment: any, provider: any): Promise<{
    candidates: Candidate[];
    noResults: SourceType[];
    searchErrors: Array<{ source_type: SourceType; code: string; request_id: string | null }>;
}> {
    const profile = assessment.business_profile || {};
    const presence = profile.public_presence || {};
    const businessName = String(profile.business_name || assessment.business_name || "").trim();
    const location = String(profile.location || "").trim();
    const searchQueries = buildInspectionSearchQueries({ businessName, location });
    const candidates: Candidate[] = [];
    const seen = new Set<string>();
    const noResults: SourceType[] = [];
    const searchErrors: Array<{ source_type: SourceType; code: string; request_id: string | null }> = [];

    const websiteUrl = presence.website_url ? normalisePublicUrl(presence.website_url) : null;
    const googleUrl = presence.google_business_profile_url
        ? normalisePublicUrl(presence.google_business_profile_url)
        : null;
    const socials = Array.isArray(presence.social_profile_urls)
        ? presence.social_profile_urls.slice(0, 4)
        : [];

    if (websiteUrl) {
        if (isSocialUrl(websiteUrl) || isGoogleMapsUrl(websiteUrl)) {
            throw new Error("The supplied website URL must be a business website, not a social or Google Maps profile.");
        }
        addCandidate(candidates, seen, {
            source_type: "website", platform: null, requested_url: websiteUrl,
            source_url: websiteUrl, source_title: null, search_snippet: null
        });
    } else {
        try {
            const search = await provider.search(
                searchQueries.website,
                { excludeDomains: "instagram.com,facebook.com,tiktok.com,linkedin.com,google.com" }
            );
            const match = search.results.find((item: any) => {
                const url = safePublicUrl(item.url);
                return url && !isSocialUrl(url) && !isGoogleMapsUrl(url);
            });
            if (match) {
                addCandidate(candidates, seen, {
                    source_type: "website", platform: null, requested_url: null,
                    source_url: match.url, source_title: match.title, search_snippet: match.snippet,
                    search_request_id: search.requestId || null
                });
            } else noResults.push("website");
        } catch (error) {
            searchErrors.push({
                source_type: "website",
                code: String((error as any)?.providerCode || "search_error"),
                request_id: (error as any)?.requestId || null
            });
        }
    }

    if (googleUrl) {
        if (!isGoogleMapsUrl(googleUrl)) throw new Error("The Google Business Profile field must contain a Google Maps or Google profile link.");
        addCandidate(candidates, seen, {
            source_type: "google_business_profile", platform: "google_maps", requested_url: googleUrl,
            source_url: googleUrl, source_title: null, search_snippet: null
        });
    } else {
        try {
            const search = await provider.search(
                searchQueries.googleBusinessProfile,
                { includeDomains: "google.com,google.co.za,maps.app.goo.gl,g.page" }
            );
            const match = search.results.find((item: any) => {
                const url = safePublicUrl(item.url);
                return url && isGoogleMapsUrl(url);
            });
            if (match) {
                addCandidate(candidates, seen, {
                    source_type: "google_business_profile", platform: "google_maps", requested_url: null,
                    source_url: match.url, source_title: match.title, search_snippet: match.snippet,
                    search_request_id: search.requestId || null
                });
            } else noResults.push("google_business_profile");
        } catch (error) {
            searchErrors.push({
                source_type: "google_business_profile",
                code: String((error as any)?.providerCode || "search_error"),
                request_id: (error as any)?.requestId || null
            });
        }
    }

    const requestedPlatforms = new Set<string>();
    for (const entry of socials) {
        if (!entry || typeof entry.url !== "string" || !entry.url.trim()) continue;
        const url = normalisePublicUrl(entry.url);
        if (!url) continue;
        const platform = detectPlatform(url);
        if (!platform || (entry.platform && entry.platform !== platform)) {
            throw new Error("Each social profile URL must match its selected public platform.");
        }
        requestedPlatforms.add(platform);
        addCandidate(candidates, seen, {
            source_type: "social_profile", platform, requested_url: url,
            source_url: url, source_title: null, search_snippet: null
        });
    }

    const supportedSocialPlatforms = ["instagram", "facebook", "tiktok", "linkedin"];
    const missingSocialPlatforms = supportedSocialPlatforms.filter((platform) =>
        !requestedPlatforms.has(platform)
    );
    if (missingSocialPlatforms.length && candidates.length < MAX_FETCH_URLS) {
        try {
            const search = await provider.search(
                searchQueries.socialProfile,
                { includeDomains: "instagram.com,facebook.com,tiktok.com,linkedin.com" }
            );
            const discoveredPlatforms = new Set<string>();
            for (const item of search.results) {
                const platform = detectPlatform(item.url);
                if (!platform || requestedPlatforms.has(platform) || discoveredPlatforms.has(platform)) continue;
                const candidateUrl = safePublicUrl(item.url);
                if (!candidateUrl) continue;
                discoveredPlatforms.add(platform);
                addCandidate(candidates, seen, {
                    source_type: "social_profile", platform, requested_url: null,
                    source_url: candidateUrl, source_title: item.title, search_snippet: item.snippet,
                    search_request_id: search.requestId || null
                });
                if (discoveredPlatforms.size >= missingSocialPlatforms.length ||
                    candidates.length >= MAX_FETCH_URLS) break;
            }
            if (!discoveredPlatforms.size) noResults.push("social_profile");
        } catch (error) {
            searchErrors.push({
                source_type: "social_profile",
                code: String((error as any)?.providerCode || "search_error"),
                request_id: (error as any)?.requestId || null
            });
        }
    }

    return { candidates: candidates.slice(0, MAX_FETCH_URLS), noResults, searchErrors };
}

function sourceRow(
    inspectionId: string,
    candidate: Candidate | null,
    sourceType: SourceType,
    status: string,
    extra: Record<string, unknown> = {}
) {
    return {
        inspection_id: inspectionId,
        source_type: sourceType,
        source_status: status,
        platform: candidate?.platform || null,
        requested_url: candidate?.requested_url || null,
        source_url: candidate?.source_url || null,
        source_title: candidate?.source_title || null,
        provider_request_id: candidate?.search_request_id || null,
        identity_match_status: "not_checked",
        identity_match_basis: [],
        observations: {},
        ...extra
    };
}

async function persistEvidence(service: any, rows: any[]) {
    if (!rows.length) return;
    const { error } = await service.from("business_assessment_evidence").insert(rows);
    if (error) throw new Error("Evidence records could not be saved (" + error.code + ").");
}

async function processInspection(inspectionId: string, assessmentId: string, provider: any) {
    const service = createServiceClient();
    let evidenceRows: any[] = [];
    let evidencePersisted = false;
    let searchErrors: Array<{ source_type: SourceType; code: string; request_id: string | null }> = [];
    try {
        const { data: run, error: runError } = await service
            .from("business_assessment_inspections")
            .select("id, assessment_id, consent_version")
            .eq("id", inspectionId)
            .single();
        if (runError || !run) throw new Error("inspection_run_unavailable");

        if (!OPEN_SOURCE_PROVIDER_APPROVED) {
            throw new Error("provider_review_not_approved");
        }

        const { data: assessment, error: assessmentError } = await service
            .from("business_assessments")
            .select("id, business_name, industry, business_profile")
            .eq("id", assessmentId)
            .single();
        if (assessmentError || !assessment) throw new Error("assessment_unavailable");

        const profile = assessment.business_profile || {};
        const presence = profile.public_presence || {};
        if (presence.inspection_consent !== true || presence.inspection_consent_version !== CONSENT_VERSION ||
            run.consent_version !== CONSENT_VERSION) {
            throw new Error("inspection_consent_unavailable");
        }

        const { error: runningUpdateError } = await service
            .from("business_assessment_inspections")
            .update({
                status: "running",
                started_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            })
            .eq("id", inspectionId);
        if (runningUpdateError) throw new Error("inspection_status_update_failed");

        const { candidates, noResults, searchErrors: foundSearchErrors } = await discoverCandidates(assessment, provider);
        searchErrors = foundSearchErrors;

        for (const sourceType of noResults) {
            evidenceRows.push(sourceRow(inspectionId, null, sourceType, "not_found_in_search"));
        }

        for (const entry of searchErrors) {
            evidenceRows.push(sourceRow(inspectionId, null, entry.source_type, "fetch_error", {
                provider_error_code: entry.code,
                provider_request_id: entry.request_id
            }));
        }

        const fetchedCandidates = candidates.slice(0, MAX_FETCH_URLS);
        if (fetchedCandidates.length) {
            let fetchResponse: any = null;
            let fetchBatchErrorCode = "";
            try {
                fetchResponse = await provider.fetch(
                    fetchedCandidates.map((item: Candidate) => item.source_url)
                );
            } catch (error) {
                fetchBatchErrorCode = String((error as any)?.providerCode ||
                    (error as Error)?.message || "fetch_error").slice(0, 80);
            }

            const results = Array.isArray(fetchResponse?.results) ? fetchResponse.results : [];
            const resultByUrl = new Map<string, any>();
            results.forEach((item: any, index: number) => {
                const original = item?.url || fetchedCandidates[index]?.source_url;
                try {
                    const key = normalisePublicUrl(original) || String(original);
                    if (!resultByUrl.has(key)) resultByUrl.set(key, item);
                } catch {
                    // An invalid provider result cannot become evidence.
                }
            });

            for (const candidate of fetchedCandidates) {
                if (!fetchResponse) {
                    const code = fetchBatchErrorCode || "fetch_error";
                    evidenceRows.push(sourceRow(
                        inspectionId,
                        candidate,
                        candidate.source_type,
                        mapInspectionFetchError(code),
                        {
                            provider_error_code: code,
                            provider_request_id: candidate.search_request_id || null
                        }
                    ));
                    continue;
                }

                const key = normalisePublicUrl(candidate.source_url) || candidate.source_url;
                const fetched = resultByUrl.get(key);
                if (!fetched) {
                    const code = "fetch_result_missing";
                    evidenceRows.push(sourceRow(
                        inspectionId,
                        candidate,
                        candidate.source_type,
                        mapInspectionFetchError(code),
                        {
                            provider_error_code: code,
                            provider_request_id: fetchResponse.requestId || candidate.search_request_id || null
                        }
                    ));
                    continue;
                }

                if (fetched.success === false) {
                    const code = String(fetched.error_code || "fetch_error").slice(0, 80);
                    evidenceRows.push(sourceRow(
                        inspectionId,
                        candidate,
                        candidate.source_type,
                        mapInspectionFetchError(code),
                        {
                            provider_error_code: code,
                            upstream_status: Number.isInteger(fetched.status_code)
                                ? fetched.status_code : null,
                            provider_request_id: fetchResponse.requestId || candidate.search_request_id || null
                        }
                    ));
                    continue;
                }

                const finalRaw = String(fetched.final_url || fetched.url || candidate.source_url);
                let finalUrl: string;
                try {
                    finalUrl = normalisePublicUrl(finalRaw) || "";
                } catch {
                    evidenceRows.push(sourceRow(
                        inspectionId,
                        candidate,
                        candidate.source_type,
                        "unreachable",
                        {
                            final_url: null,
                            provider_error_code: "invalid_redirect_url",
                            provider_request_id: fetchResponse.requestId || null
                        }
                    ));
                    continue;
                }
                if (!finalUrl) {
                    evidenceRows.push(sourceRow(
                        inspectionId,
                        candidate,
                        candidate.source_type,
                        "unreachable",
                        {
                            provider_error_code: "invalid_redirect_url",
                            provider_request_id: fetchResponse.requestId || null
                        }
                    ));
                    continue;
                }

                const text = String(fetched.text || "").slice(0, 40000);
                const title = String(fetched.title || candidate.source_title || "");
                const description = String(fetched.description || "");
                const identity = matchBusinessIdentity({
                    businessName: profile.business_name || assessment.business_name,
                    location: profile.location,
                    title,
                    text: text.slice(0, 12000),
                    sourceType: candidate.source_type,
                    sourceUrl: finalUrl,
                    expectedPlatform: candidate.platform || undefined
                });
                const observations = buildPageObservations({
                    title,
                    description,
                    language: fetched.language,
                    links: fetched.links,
                    text
                });
                const sourceStatus = identity.status === "confirmed"
                    ? "observed"
                    : identity.status === "rejected" ? "unverifiable" : "needs_admin_review";
                const excerpt = sanitiseExcerpt(text, 500);
                const contentHash = Array.from(new Uint8Array(await crypto.subtle.digest(
                    "SHA-256",
                    new TextEncoder().encode(text)
                )), (byte) => byte.toString(16).padStart(2, "0")).join("");

                evidenceRows.push(sourceRow(
                    inspectionId,
                    candidate,
                    candidate.source_type,
                    sourceStatus,
                    {
                        final_url: finalUrl,
                        source_title: sanitiseExcerpt(title, 180) || null,
                        observations: {
                            ...observations,
                            search_title: candidate.source_title || null,
                            search_snippet: sanitiseExcerpt(candidate.search_snippet || "", 300) || null
                        },
                        evidence_excerpt: excerpt,
                        identity_match_status: identity.status,
                        identity_match_basis: identity.basis,
                        provider_request_id: fetchResponse.requestId || candidate.search_request_id || null,
                        upstream_status: Number.isInteger(fetched.status_code) ? fetched.status_code : null,
                        content_sha256: contentHash,
                        observed_at: new Date().toISOString()
                    }
                ));
            }
        }
        await persistEvidence(service, evidenceRows);
        evidencePersisted = true;
        const failures = evidenceRows.filter((row) =>
            ["blocked", "unreachable", "timeout", "fetch_error"].includes(row.source_status)
        );
        const observed = evidenceRows.some((row) => row.source_status === "observed");
        const status = failures.length
            ? (observed || evidenceRows.length > failures.length ? "partial" : "failed")
            : "completed";
        const { error: completionUpdateError } = await service
            .from("business_assessment_inspections")
            .update({
                status,
                failure_code: failures.length ? "one_or_more_sources_unavailable" : null,
                failure_summary: failures.length
                    ? "Some public sources could not be checked. Review the source-specific results and limitations."
                    : null,
                completed_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            })
            .eq("id", inspectionId);
        if (completionUpdateError) throw new Error("inspection_status_update_failed");
    } catch (error) {
        const message = String((error as Error)?.message || "inspection_failed").slice(0, 120);
        if (evidenceRows.length && !evidencePersisted) {
            try {
                await persistEvidence(service, evidenceRows);
                evidencePersisted = true;
            } catch {
                // Preserve the run failure even when evidence persistence also fails.
            }
        }
        await service.from("business_assessment_inspections").update({
            status: "failed",
            failure_code: ["provider_not_configured", "provider_review_not_approved"].includes(message)
                ? message : "inspection_failed",
            failure_summary: "The inspection did not complete. No unverified claim should be treated as a finding.",
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }).eq("id", inspectionId);
    }
}

Deno.serve(async (request) => {
    const origin = request.headers.get("origin") || "";
    if (request.method === "OPTIONS") {
        if (origin && !ALLOWED_ORIGINS.has(origin)) {
            return new Response(null, { status: 403, headers: corsHeaders("") });
        }
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, origin);
    if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: "Request origin is not allowed." }, 403);
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY) {
        return jsonResponse({ error: "The inspection service is temporarily unavailable." }, 503, origin);
    }

    let body: any;
    try {
        body = await readJsonBody(request);
    } catch (error) {
        return jsonResponse({ error: (error as Error).message }, Number((error as any).status || 400), origin);
    }

    if (!isUuid(body?.assessment_id) || !isUuid(body?.idempotency_key)) {
        return jsonResponse({ error: "A valid assessment and inspection reference are required." }, 400, origin);
    }
    const adminUserId = await verifyAdmin(request);
    if (!adminUserId) {
        return jsonResponse({ error: "Swayphics administrator access is required." }, 403, origin);
    }

    const service = createServiceClient();
    const { data: assessment, error: assessmentError } = await service
        .from("business_assessments")
        .select("id, business_name, business_profile")
        .eq("id", body.assessment_id)
        .maybeSingle();
    if (assessmentError || !assessment) return jsonResponse({ error: "The assessment could not be found." }, 404, origin);

    const profile = assessment.business_profile || {};
    const presence = profile.public_presence || {};
    if (presence.inspection_consent !== true ||
        presence.inspection_consent_version !== CONSENT_VERSION ||
        !String(profile.business_name || assessment.business_name || "").trim() ||
        !String(profile.location || "").trim()) {
        return jsonResponse({
            error: "This assessment does not contain the required permission and business details for public-source inspection."
        }, 409, origin);
    }

    if (!OPEN_SOURCE_PROVIDER_APPROVED) {
        return jsonResponse({
            code: "respondent_data_provider_processing_disabled",
            error: "Provider-driven inspection is disabled in this build. Assessment details, respondent contact data and submitted URLs are not sent to external search or page-fetch providers."
        }, 503, origin);
    }

    let inspectionProvider: any;
    try {
        inspectionProvider = createInspectionProvider();
    } catch {
        return jsonResponse({
            code: "provider_not_configured",
            error: "Public-presence inspection services are not configured. No inspection was queued."
        }, 503, origin);
    }

    const { data: existing, error: existingError } = await service
        .from("business_assessment_inspections")
        .select("id, status")
        .eq("assessment_id", body.assessment_id)
        .eq("idempotency_key", body.idempotency_key)
        .maybeSingle();
    if (existingError) return jsonResponse({ error: "The inspection request could not be checked." }, 503, origin);
    if (existing) {
        return jsonResponse({ ok: true, inspection_id: existing.id, status: existing.status, idempotent_replay: true }, 200, origin);
    }

    const { data: active, error: activeError } = await service
        .from("business_assessment_inspections")
        .select("id, status, created_at")
        .eq("assessment_id", body.assessment_id)
        .in("status", ["queued", "running"])
        .maybeSingle();
    if (activeError) return jsonResponse({ error: "An active inspection could not be checked." }, 503, origin);    const rateWindowStart = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: recentRuns, error: rateError } = await service
        .from("business_assessment_inspections")
        .select("id", { count: "exact", head: true })
        .eq("requested_by", adminUserId)
        .gte("created_at", rateWindowStart);
    if (rateError) return jsonResponse({ error: "The inspection limit could not be checked." }, 503, origin);
    if ((recentRuns || 0) >= 20) {
        return jsonResponse({
            error: "The inspection limit has been reached. Try again later."
        }, 429, origin);
    }


    if (active) {
        const started = Date.parse(active.created_at || "");
        const stale = Number.isFinite(started) && Date.now() - started > 5 * 60 * 1000;
        if (!stale) {
            return jsonResponse({ ok: true, inspection_id: active.id, status: active.status, existing_active_run: true }, 200, origin);
        }
        await service.from("business_assessment_inspections").update({
            status: "failed",
            failure_code: "stale_worker",
            failure_summary: "The previous inspection did not finish. It can be retried safely.",
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }).eq("id", active.id);
    }

    const { data: run, error: insertError } = await service
        .from("business_assessment_inspections")
        .insert({
            assessment_id: body.assessment_id,
            inspection_version: INSPECTION_VERSION,
            status: "queued",
            requested_sources: [
                "website",
                "google_business_profile",
                "social_profile"
            ],
            idempotency_key: body.idempotency_key,
            requested_by: adminUserId,
            consent_version: CONSENT_VERSION,
            provider: "open_source",
            provider_review_reference: OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE
        })
        .select("id, status")
        .single();

    if (insertError || !run) {
        if (insertError?.code === "23505") {
            const { data: replay } = await service
                .from("business_assessment_inspections")
                .select("id, status")
                .eq("assessment_id", body.assessment_id)
                .eq("idempotency_key", body.idempotency_key)
                .maybeSingle();
            if (replay) {
                return jsonResponse({ ok: true, inspection_id: replay.id, status: replay.status, idempotent_replay: true }, 200, origin);
            }
            const { data: concurrent } = await service
                .from("business_assessment_inspections")
                .select("id, status")
                .eq("assessment_id", body.assessment_id)
                .in("status", ["queued", "running"])
                .maybeSingle();
            if (concurrent) {
                return jsonResponse({ ok: true, inspection_id: concurrent.id, status: concurrent.status, existing_active_run: true }, 200, origin);
            }
        }
        return jsonResponse({ error: "The inspection could not be queued. Please retry." }, 503, origin);
    }

    const task = processInspection(run.id, assessment.id, inspectionProvider);
    try {
        EdgeRuntime.waitUntil(task);
    } catch {
        void task;
    }
    return jsonResponse({ ok: true, inspection_id: run.id, status: "queued" }, 202, origin);
});
