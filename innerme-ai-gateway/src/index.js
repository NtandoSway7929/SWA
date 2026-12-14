const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_BODY_BYTES = 8 * 1024;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 12000;
const MAX_OUTPUT_TOKENS = 700;
const MIN_SECRET_LENGTH = 32;
const ALLOWED_ROLES = new Set(["system", "user", "assistant"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function equalSecret(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string" || !candidate || !expected) return false;
  const a = new TextEncoder().encode(candidate);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

/**
 * Read no more than MAX_BODY_BYTES into memory. Content-Length is only an
 * early-rejection hint; the streamed byte count is authoritative.
 */
async function readLimitedBody(request) {
  let reader;
  try {
    reader = request.body?.getReader();
    if (!reader) return { text: "" };

    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        try { await reader.cancel(); } catch { /* Ignore cancellation failures. */ }
        return { error: true };
      }

      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        try { await reader.cancel(); } catch { /* Ignore cancellation failures. */ }
        return { tooLarge: true };
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { error: true };
  } finally {
    try { reader?.releaseLock(); } catch { /* The stream may already be cancelled. */ }
  }
}

function validatePayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Request body must be a JSON object.";
  if (!Array.isArray(value.messages) || value.messages.length < 1 || value.messages.length > MAX_MESSAGES) return "Invalid message count.";
  let total = 0;
  for (const message of value.messages) {
    if (!message || typeof message !== "object" || !ALLOWED_ROLES.has(message.role)) return "Unsupported message role.";
    if (typeof message.content !== "string" || message.content.length < 1 || message.content.length > MAX_MESSAGE_CHARS) return "Invalid message content length.";
    total += message.content.length;
    if (total > MAX_TOTAL_CHARS) return "Request content is too large.";
  }
  if (value.max_tokens !== undefined && (!Number.isInteger(value.max_tokens) || value.max_tokens < 1 || value.max_tokens > MAX_OUTPUT_TOKENS)) return "Invalid output token limit.";
  if (value.temperature !== undefined && (!Number.isFinite(value.temperature) || value.temperature < 0 || value.temperature > 2)) return "Invalid temperature.";
  if (value.model !== undefined) return "Caller-supplied model selection is not supported.";
  return null;
}

export async function handleRequest(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (typeof env.INNERME_GATEWAY_SECRET !== "string" || env.INNERME_GATEWAY_SECRET.length < MIN_SECRET_LENGTH) {
    return json({ error: "gateway_not_configured" }, 503);
  }
  if (!equalSecret(request.headers.get("x-innerme-gateway-key"), env.INNERME_GATEWAY_SECRET)) return json({ error: "unauthorized" }, 401);
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return json({ error: "unsupported_media_type" }, 415);

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  const body = await readLimitedBody(request);
  if (body.tooLarge) return json({ error: "payload_too_large" }, 413);
  if (body.error) return json({ error: "invalid_body" }, 400);

  let payload;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const validationError = validatePayload(payload);
  if (validationError) return json({ error: "invalid_request", message: validationError }, 400);
  if (!env.AI || typeof env.AI.run !== "function") return json({ error: "inference_unavailable" }, 503);

  try {
    const result = await env.AI.run(MODEL, {
      messages: payload.messages,
      max_tokens: payload.max_tokens ?? 256,
      temperature: payload.temperature ?? 0.5,
    }, {
      // Propagate client disconnects and the Supabase caller's timeout to inference.
      signal: request.signal,
    });
    const content = typeof result?.response === "string"
      ? result.response
      : typeof result?.choices?.[0]?.message?.content === "string"
        ? result.choices[0].message.content
        : null;
    if (content === null) return json({ error: "invalid_provider_response" }, 502);
    const usage = result?.usage && typeof result.usage === "object" ? result.usage : null;
    return json({ ok: true, model: MODEL, content, usage });
  } catch {
    // Never log provider errors: they may contain request metadata.
    return json({ error: "inference_failed" }, 502);
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
