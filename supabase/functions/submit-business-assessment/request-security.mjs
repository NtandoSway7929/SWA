// Supabase-hosted Edge Functions receive the platform-controlled
// cf-connecting-ip header. Do not trust caller-controlled forwarding headers.
export function getTrustedClientIp(request) {
    if (!request || !request.headers || typeof request.headers.get !== "function") {
        return null;
    }

    const rawValue = request.headers.get("cf-connecting-ip");
    if (typeof rawValue !== "string") return null;

    const clientIp = rawValue.trim();
    if (!clientIp || clientIp.length > 80 || /[\s,]/.test(clientIp)) {
        return null;
    }

    return clientIp;
}
