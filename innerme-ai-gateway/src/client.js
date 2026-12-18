/**
 * Server-side adapter for the isolated InnerMe Cloudflare Worker.
 * Never call this module from browser code.
 */
export async function requestInnerMeGateway({
  endpoint,
  secret,
  messages,
  maxTokens = 256,
  fetchImpl = fetch,
}) {
  if (typeof endpoint !== "string" || !endpoint.trim()) {
    throw new Error("gateway_endpoint_missing");
  }
  let parsed;
  try { parsed = new URL(endpoint); } catch { throw new Error("gateway_endpoint_invalid"); }
  if (parsed.protocol !== "https:") throw new Error("gateway_endpoint_must_use_https");
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("gateway_secret_missing_or_invalid");
  }
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
    throw new Error("gateway_messages_invalid");
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 700) {
    throw new Error("gateway_max_tokens_invalid");
  }

  const response = await fetchImpl(parsed.toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-innerme-gateway-key": secret,
    },
    body: JSON.stringify({ messages, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
    redirect: "error",
  });

  if (!response.ok) {
    // Do not surface upstream response bodies: they may contain provider details.
    throw new Error("gateway_http_" + response.status);
  }
  const payload = await response.json();
  if (payload?.ok !== true || typeof payload?.content !== "string" || !payload.content.trim()) {
    throw new Error("gateway_response_invalid");
  }

  return {
    model: typeof payload.model === "string" ? payload.model : "cloudflare-workers-ai",
    candidates: [{ content: { parts: [{ text: payload.content.trim() }] } }],
  };
}
