// Supabase-hosted Edge Functions receive the platform-controlled
// cf-connecting-ip header. Do not trust caller-controlled forwarding headers.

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
