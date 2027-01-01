// Request-security helpers for public BOF Edge Function ingress.
// Trusts only Cloudflare's cf-connecting-ip (and optional first-party
// bof-public-gateway HMAC signature). Never falls back to caller-spoofable
// x-real-ip or x-forwarded-for headers.

function isValidIpv4Address(value) {
    const octets = value.split(".");
    if (octets.length !== 4) return false;
    return octets.every((octet) =>
        /^(0|[1-9][0-9]{0,2})$/.test(octet) && Number(octet) <= 255
    );
}

function isValidIpv6Address(value) {
    if (!value.includes(":") || value.startsWith("[") || value.endsWith("]")) {
        return false;
    }
    try {
        const parsed = new URL(`http://[${value}]/`);
        return parsed.hostname.startsWith("[") && parsed.hostname.endsWith("]");
    } catch {
        return false;
    }
}

export function isValidClientIp(value) {
    if (typeof value !== "string") return false;
    return value.includes(":") ? isValidIpv6Address(value) : isValidIpv4Address(value);
}

export function getTrustedClientIp(request) {
    if (!request || !request.headers || typeof request.headers.get !== "function") {
        return null;
    }
    const rawValue = request.headers.get("cf-connecting-ip");
    if (typeof rawValue !== "string") return null;
    const clientIp = rawValue.trim();
    if (!clientIp || clientIp.length > 80 || /[\s,]/.test(clientIp) || !isValidClientIp(clientIp)) {
        return null;
    }
    return clientIp;
}

export async function readBoundedRequestText(request, maxBytes) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
        throw new TypeError("maxBytes must be a positive safe integer.");
    }
    const declaredLength = request?.headers?.get?.("content-length");
    if (declaredLength !== null && declaredLength !== undefined &&
        /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
        throw Object.assign(new Error("The request is too large."), { status: 413 });
    }
    if (!request?.body) return "";
    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                try {
                    await reader.cancel();
                } catch {
                    // Preserve 413 response if stream cancellation fails.
                }
                throw Object.assign(new Error("The request is too large."), { status: 413 });
            }
            chunks.push(value);
        }
    } finally {
        try {
            reader.releaseLock();
        } catch {
            // Stream reader already released.
        }
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
}

export function isJsonContentType(value) {
    if (typeof value !== "string") return false;
    const mediaType = value.split(";", 1)[0].trim().toLowerCase();
    return mediaType === "application/json";
}

export async function verifyEdgeGatewaySignature(request, rawBody, sharedSecret) {
    if (!sharedSecret) return { verified: false, required: false };
    const providedSig = request.headers.get("x-swayphics-edge-signature") || "";
    const timestamp = request.headers.get("x-swayphics-edge-timestamp") || "";
    const edgeIp = request.headers.get("x-swayphics-client-ip") || "";
    if (!providedSig || !timestamp || !edgeIp || !isValidClientIp(edgeIp)) {
        return { verified: false, required: true };
    }
    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 300_000) {
        return { verified: false, required: true };
    }
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(sharedSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );
    const payload = `${timestamp}.${edgeIp}.${rawBody}`;
    const expectedBytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
    const expectedHex = Array.from(expectedBytes, (b) => b.toString(16).padStart(2, "0")).join("");
    if (expectedHex.length !== providedSig.length) {
        return { verified: false, required: true };
    }
    let diff = 0;
    for (let i = 0; i < expectedHex.length; i += 1) {
        diff |= expectedHex.charCodeAt(i) ^ providedSig.charCodeAt(i);
    }
    return { verified: diff === 0, required: true, edgeIp };
}
