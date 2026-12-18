// This helper assumes hosted requests reach the function through Supabase's
// managed Cloudflare ingress, which overwrites caller-supplied CF-Connecting-IP.
// Cloudflare documents the header's edge-to-origin meaning, but Supabase does
// not publish a formal Edge Function guarantee for this exact trust boundary.
// Verify spoofed-header behaviour on an isolated project before production use.
// Never fall back to caller-controlled x-real-ip or x-forwarded-for values.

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
        // The URL parser validates IPv6 address syntax, including compressed
        // and IPv4-mapped forms. Brackets are added only for parsing.
        const parsed = new URL(`http://[${value}]/`);
        return parsed.hostname.startsWith("[") && parsed.hostname.endsWith("]");
    } catch {
        return false;
    }
}

function isValidClientIp(value) {
    return value.includes(":")
        ? isValidIpv6Address(value)
        : isValidIpv4Address(value);
}

export function getTrustedClientIp(request) {
    if (!request || !request.headers || typeof request.headers.get !== "function") {
        return null;
    }

    const rawValue = request.headers.get("cf-connecting-ip");
    if (typeof rawValue !== "string") return null;

    const clientIp = rawValue.trim();
    if (
        !clientIp ||
        clientIp.length > 80 ||
        /[\s,]/.test(clientIp) ||
        !isValidClientIp(clientIp)
    ) {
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
                    // Preserve the intended 413 response if stream cancellation fails.
                }
                throw Object.assign(new Error("The request is too large."), { status: 413 });
            }

            chunks.push(value);
        }
    } finally {
        try {
            reader.releaseLock();
        } catch {
            // A cancelled/errored stream may already have released the reader.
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
