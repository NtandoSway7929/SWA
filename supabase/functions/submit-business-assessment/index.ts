import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import {
    CONTACT_NOTICE_VERSION,
    normalizeAssessmentPayload,
    buildBusinessOpportunityReport
} from "./rules.mjs";
import {
    getTrustedClientIp,
    readBoundedRequestText,
    isJsonContentType,
    verifyEdgeGatewaySignature
} from "./request-security.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const EDGE_GATEWAY_SECRET = Deno.env.get("BOF_EDGE_GATEWAY_SECRET") ?? "";
const TURNSTILE_SECRET_KEY = Deno.env.get("TURNSTILE_SECRET_KEY") ?? "";

const ALLOWED_ORIGINS = new Set([
    "https://swayphics.co.za",
    "https://www.swayphics.co.za"
]);
const MAX_BODY_BYTES = 16_000;

function corsHeaders(origin = "") {
    const headers: Record<string, string> = {
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-swayphics-edge-signature, x-swayphics-edge-timestamp, x-swayphics-client-ip",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
    if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
    return headers;
}

function jsonResponse(payload: unknown, status: number, origin: string, extraHeaders: Record<string, string> = {}) {
    return Response.json(payload, {
        status,
        headers: {
            ...corsHeaders(origin),
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            ...extraHeaders
        }
    });
}

function cleanContactText(value: unknown, fieldName: string, maxLength: number, required = false) {
    if (value === undefined || value === null) value = "";
    if (typeof value !== "string") throw new Error(`${fieldName} must be text.`);
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
    if (required && cleaned.length < 2) throw new Error(`${fieldName} is required.`);
    if (cleaned.length > maxLength) throw new Error(`${fieldName} is too long.`);
    return cleaned;
}

function validUuid(value: unknown): value is string {
    return typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validEmail(value: string) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function sha256Hex(value: string) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacIdentifier(value: string) {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(SERVICE_ROLE_KEY),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
    return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function generateOpaqueToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyTurnstileIfConfigured(token: unknown, clientIp: string) {
    if (!TURNSTILE_SECRET_KEY) return true;
    if (typeof token !== "string" || token.trim().length < 10) return false;
    const form = new URLSearchParams();
    form.set("secret", TURNSTILE_SECRET_KEY);
    form.set("response", token.trim());
    form.set("remoteip", clientIp);
    const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: form
    });
    if (!resp.ok) return false;
    const data = await resp.json();
    return Boolean(data?.success);
}

function createServiceClient() {
    return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false }
    });
}

type ServiceClient = ReturnType<typeof createServiceClient>;

async function enforceRateLimit(
    supabase: ServiceClient,
    scope: string,
    identifier: string,
    maxAttempts: number,
    windowSeconds: number
) {
    const identifierHash = await hmacIdentifier(`${scope}:${identifier}`);
    const { data, error } = await supabase.rpc("take_business_assessment_rate_limit", {
        p_scope: scope,
        p_identifier_hash: identifierHash,
        p_max_attempts: maxAttempts,
        p_window_seconds: windowSeconds
    });
    if (error) throw new Error("Rate limit check unavailable.");
    const result = Array.isArray(data) ? data[0] : data;
    if (!result || typeof result.allowed !== "boolean") {
        throw new Error("Rate limit check returned an invalid result.");
    }
    return result;
}

function rateLimitedResponse(retryAfter: number, origin: string) {
    return jsonResponse(
        { error: "Too many requests. Please wait before trying again." },
        429,
        origin,
        { "Retry-After": String(Math.max(1, retryAfter || 60)) }
    );
}

async function resolveTrustedIp(request: Request, rawBody: string): Promise<{ ip: string | null; status: number; error?: string }> {
    if (EDGE_GATEWAY_SECRET) {
        const edgeCheck = await verifyEdgeGatewaySignature(request, rawBody, EDGE_GATEWAY_SECRET);
        if (!edgeCheck.verified) {
            return { ip: null, status: 403, error: "Forbidden: valid Swayphics edge gateway signature required." };
        }
        return { ip: edgeCheck.edgeIp ?? null, status: 200 };
    }
    const ip = getTrustedClientIp(request);
    if (!ip) {
        return { ip: null, status: 503, error: "Assessment submission is temporarily unavailable. Please try again." };
    }
    return { ip, status: 200 };
}

async function completeAssessment(
    supabase: ServiceClient,
    body: Record<string, unknown>,
    clientIp: string,
    origin: string
) {
    let normalized;
    try {
        normalized = normalizeAssessmentPayload(body);
    } catch (error) {
        return jsonResponse({ error: (error as Error).message }, 400, origin);
    }

    const turnstileOk = await verifyTurnstileIfConfigured(body?.turnstile_token, clientIp);
    if (!turnstileOk) {
        return jsonResponse({ error: "Security verification could not be confirmed. Please retry." }, 403, origin);
    }

    try {
        const limit = await enforceRateLimit(supabase, "assessment_ip", clientIp, 10, 3600);
        if (!limit.allowed) return rateLimitedResponse(limit.retry_after_seconds, origin);
    } catch {
        return jsonResponse({ error: "Assessment submission is temporarily unavailable. Please try again." }, 503, origin);
    }

    const existingResult = await supabase
        .from("business_assessments")
        .select("id, assessment_version, report")
        .eq("submission_key", normalized.submissionKey)
        .maybeSingle();

    if (existingResult.error) {
        return jsonResponse({ error: "We could not process your assessment right now. Please try again." }, 503, origin);
    }
    if (existingResult.data) {
        return jsonResponse({
            ok: true,
            assessment_id: existingResult.data.id,
            assessment_version: existingResult.data.assessment_version,
            report: existingResult.data.report
        }, 200, origin);
    }

    const generated = buildBusinessOpportunityReport(normalized);
    const reportToken = generateOpaqueToken();
    const reportTokenHash = await sha256Hex(reportToken);
    const reportExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

    const insertResult = await supabase
        .from("business_assessments")
        .insert({
            assessment_version: normalized.assessmentVersion,
            status: "completed",
            discovery_origin: "public_diagnostic",
            qualification_status: "unreviewed",
            business_name: normalized.businessName || null,
            industry: normalized.industry,
            business_profile: normalized.businessProfile,
            public_presence_urls: normalized.publicPresenceUrls,
            inspection_consent_granted: normalized.inspectionConsentGranted,
            inspection_consent_version: normalized.inspectionConsentVersion,
            responses: normalized.responses,
            findings: generated.findings,
            report: generated.report,
            contact_requested: false,
            submission_key: normalized.submissionKey,
            report_access_token_hash: reportTokenHash,
            report_access_expires_at: reportExpiresAt
        })
        .select("id, assessment_version, report")
        .single();

    if (insertResult.error) {
        return jsonResponse({ error: "We could not save your assessment right now. Please try again." }, 503, origin);
    }

    return jsonResponse({
        ok: true,
        assessment_id: insertResult.data.id,
        assessment_version: insertResult.data.assessment_version,
        report: insertResult.data.report,
        report_access_token: reportToken,
        report_access_expires_at: reportExpiresAt
    }, 201, origin);
}

async function requestContact(
    supabase: ServiceClient,
    body: Record<string, unknown>,
    clientIp: string,
    origin: string
) {
    try {
        const assessmentId = body?.assessment_id;
        const submissionKey = body?.submission_key;
        if (!validUuid(assessmentId) || !validUuid(submissionKey)) {
            throw new Error("A valid assessment reference is required.");
        }
        const name = cleanContactText(body?.contact_name, "Name", 120, true);
        const email = cleanContactText(body?.email, "Email address", 160, false).toLowerCase();
        const phone = cleanContactText(body?.phone, "Phone number", 40, false);
        const preferred = cleanContactText(body?.preferred_contact_method, "Preferred contact method", 24, true).toLowerCase();
        const message = cleanContactText(body?.message, "Message", 1000, false);

        if (!email && !phone) throw new Error("Provide an email address or phone number.");
        if (email && !validEmail(email)) throw new Error("Enter a valid email address.");
        if (phone && (phone.length < 6 || !/^[0-9+() .-]+$/.test(phone))) {
            throw new Error("Enter a valid phone number.");
        }
        if (!["email", "phone", "whatsapp"].includes(preferred)) {
            throw new Error("Choose a preferred contact method.");
        }
        if (preferred === "email" && !email) throw new Error("Enter an email address for email contact.");
        if (["phone", "whatsapp"].includes(preferred) && !phone) {
            throw new Error("Enter a phone number for the selected contact method.");
        }

        try {
            const ipLimit = await enforceRateLimit(supabase, "contact_ip", clientIp, 5, 3600);
            if (!ipLimit.allowed) return rateLimitedResponse(ipLimit.retry_after_seconds, origin);
            if (email) {
                const emailLimit = await enforceRateLimit(supabase, "contact_email", email, 3, 3600);
                if (!emailLimit.allowed) return rateLimitedResponse(emailLimit.retry_after_seconds, origin);
            }
        } catch {
            return jsonResponse({ error: "Contact requests are temporarily unavailable. Please try again." }, 503, origin);
        }

        const { data, error } = await supabase.rpc("request_business_assessment_contact", {
            p_assessment_id: assessmentId,
            p_submission_key: submissionKey,
            p_contact_name: name,
            p_email: email || null,
            p_phone: phone || null,
            p_preferred_contact_method: preferred,
            p_message: message || null,
            p_notice_version: CONTACT_NOTICE_VERSION
        });

        if (error) {
            if (error.code === "P0002") {
                return jsonResponse({ error: "This assessment reference could not be verified. Please restart the assessment." }, 404, origin);
            }
            if (error.code === "22023") {
                return jsonResponse({ error: "Please review the contact details and try again." }, 400, origin);
            }
            return jsonResponse({ error: "We could not submit the contact request right now. Please try again." }, 503, origin);
        }

        return jsonResponse({
            ok: true,
            contact_requested: true,
            enquiry_reference: data,
            message: "Your consultation request has been received."
        }, 200, origin);
    } catch (error) {
        return jsonResponse({ error: (error as Error).message || "Please review the contact details." }, 400, origin);
    }
}

async function lookupReport(
    supabase: ServiceClient,
    body: Record<string, unknown>,
    clientIp: string,
    origin: string
) {
    const token = typeof body?.report_access_token === "string" ? body.report_access_token.trim() : "";
    if (!/^[a-f0-9]{64}$/i.test(token)) {
        return jsonResponse({ error: "Invalid or expired report link." }, 400, origin);
    }

    try {
        const limit = await enforceRateLimit(supabase, "report_lookup_ip", clientIp, 20, 3600);
        if (!limit.allowed) return rateLimitedResponse(limit.retry_after_seconds, origin);
    } catch {
        return jsonResponse({ error: "Report lookup is temporarily unavailable." }, 503, origin);
    }

    const tokenHash = await sha256Hex(token);
    const { data, error } = await supabase.rpc("get_business_assessment_by_token", {
        p_token_hash: tokenHash
    });
    const record = Array.isArray(data) ? data[0] : data;
    if (error || !record) {
        return jsonResponse({ error: "This report link has expired or could not be found." }, 404, origin);
    }

    return jsonResponse({
        ok: true,
        assessment_id: record.id,
        assessment_version: record.assessment_version,
        report: record.report,
        contact_requested: Boolean(record.contact_requested),
        submitted_at: record.submitted_at
    }, 200, origin);
}

Deno.serve(async (request) => {
    const origin = request.headers.get("origin") || "";

    if (request.method === "OPTIONS") {
        if (origin && !ALLOWED_ORIGINS.has(origin)) {
            return new Response(null, { status: 403, headers: corsHeaders("") });
        }
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return jsonResponse({ error: "Request origin is not allowed." }, 403, "");
    }
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
        return jsonResponse({ error: "The assessment service is temporarily unavailable." }, 503, origin);
    }

    const contentType = request.headers.get("content-type") || "";
    if (!isJsonContentType(contentType)) {
        return jsonResponse({ error: "Send the assessment as JSON." }, 415, origin);
    }

    let rawBody = "";
    let body: Record<string, unknown>;
    try {
        rawBody = await readBoundedRequestText(request, MAX_BODY_BYTES);
        body = JSON.parse(rawBody);
    } catch (error) {
        const status = (error as { status?: number })?.status || 400;
        return jsonResponse({ error: (error as Error).message || "Invalid JSON request." }, status, origin);
    }

    if (typeof body?.website === "string" && body.website.trim()) {
        return jsonResponse({ ok: true, accepted: true }, 200, origin);
    }

    const ipResult = await resolveTrustedIp(request, rawBody);
    if (!ipResult.ip) {
        return jsonResponse({ error: ipResult.error || "Assessment submission is temporarily unavailable. Please try again." }, ipResult.status, origin);
    }
    const clientIp = ipResult.ip;

    const supabase = createServiceClient();

    if (body?.action === "complete_assessment") {
        return await completeAssessment(supabase, body, clientIp, origin);
    }
    if (body?.action === "request_contact") {
        return await requestContact(supabase, body, clientIp, origin);
    }
    if (body?.action === "lookup_report") {
        return await lookupReport(supabase, body, clientIp, origin);
    }
    return jsonResponse({ error: "Choose a valid assessment action." }, 400, origin);
});
