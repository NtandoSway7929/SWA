export interface InnerMeGatewayPayload {
  model: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
  http_status: number;
  candidates: Array<{
    content: {
      parts: Array<{ text: string }>;
    };
  }>;
}

export async function requestInnerMeGateway(options: {
  endpoint: string;
  secret: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  maxTokens?: number;
  temperature?: number;
  fetchImpl?: typeof fetch;
}): Promise<InnerMeGatewayPayload> {
  const { endpoint, secret, messages } = options;
  const maxTokens = options.maxTokens ?? 256;
  const temperature = options.temperature ?? 0.5;
  const fetchImpl = options.fetchImpl ?? fetch;

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("gateway_endpoint_invalid");
  }
  if (parsed.protocol !== "https:") throw new Error("gateway_endpoint_must_use_https");
  if (secret.length < 32) throw new Error("gateway_secret_missing_or_invalid");
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
    throw new Error("gateway_messages_invalid");
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 700) {
    throw new Error("gateway_max_tokens_invalid");
  }
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new Error("gateway_temperature_invalid");
  }

  const response = await fetchImpl(parsed.toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-innerme-gateway-key": secret,
    },
    body: JSON.stringify({ messages, max_tokens: maxTokens, temperature }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) {
    throw new Error("gateway_http_" + response.status);
  }

  const payload = await response.json();
  if (payload?.ok !== true || typeof payload?.content !== "string" || !payload.content.trim()) {
    throw new Error("gateway_response_invalid");
  }

  const usage = payload?.usage && typeof payload.usage === "object"
    ? {
      prompt_tokens: Number.isFinite(payload.usage.prompt_tokens) ? payload.usage.prompt_tokens : undefined,
      completion_tokens: Number.isFinite(payload.usage.completion_tokens) ? payload.usage.completion_tokens : undefined,
      total_tokens: Number.isFinite(payload.usage.total_tokens) ? payload.usage.total_tokens : undefined,
    }
    : null;

  return {
    model: typeof payload.model === "string" ? payload.model : "cloudflare-workers-ai",
    usage,
    http_status: response.status,
    candidates: [{ content: { parts: [{ text: payload.content.trim() }] } }],
  };
}


export interface InnerMeGatewayAuthenticationProbe {
  authenticated: boolean;
  http_status: number;
  inference_started: false;
}

/**
 * Verifies that the configured shared secret is accepted by the Worker without
 * invoking inference. The empty JSON object is deliberately invalid; the
 * staging Worker returns HTTP 400 only after authentication and payload parsing,
 * before checking or calling the AI binding.
 */
export async function checkInnerMeGatewayAuthentication(options: {
  endpoint: string;
  secret: string;
  fetchImpl?: typeof fetch;
}): Promise<InnerMeGatewayAuthenticationProbe> {
  const { endpoint, secret } = options;
  const fetchImpl = options.fetchImpl ?? fetch;

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("gateway_endpoint_invalid");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("gateway_endpoint_must_use_https");
  }
  if (secret.length < 32) {
    throw new Error("gateway_secret_missing_or_invalid");
  }

  const response = await fetchImpl(parsed.toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-innerme-gateway-key": secret,
    },
    body: "{}",
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    redirect: "error",
  });

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    // Do not include remote response text in errors or diagnostic output.
  }

  return {
    authenticated: response.status === 400 && payload?.error === "invalid_request",
    http_status: response.status,
    inference_started: false,
  };
}
