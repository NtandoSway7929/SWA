import { checkInnerMeGatewayAuthentication, requestInnerMeGateway } from "./innerme-gateway-client.ts";

const base = {
  endpoint: "https://innerme-ai-gateway-staging.example.workers.dev",
  secret: "a".repeat(64),
  messages: [{ role: "user" as const, content: "A non-sensitive test prompt" }],
};

Deno.test("gateway client rejects non-HTTPS endpoints before fetch", async () => {
  let called = false;
  let caught = "";
  try {
    await requestInnerMeGateway({
      ...base,
      endpoint: "http://gateway.example",
      fetchImpl: async () => { called = true; return new Response("{}"); },
    });
  } catch (error) {
    caught = error instanceof Error ? error.message : "";
  }
  if (caught !== "gateway_endpoint_must_use_https" || called) {
    throw new Error("Expected HTTPS validation before network access.");
  }
});

Deno.test("gateway client rejects short secrets before fetch", async () => {
  let called = false;
  let caught = "";
  try {
    await requestInnerMeGateway({
      ...base,
      secret: "short",
      fetchImpl: async () => { called = true; return new Response("{}"); },
    });
  } catch (error) {
    caught = error instanceof Error ? error.message : "";
  }
  if (caught !== "gateway_secret_missing_or_invalid" || called) {
    throw new Error("Expected secret validation before network access.");
  }
});

Deno.test("gateway client sends authenticated minimal payload and adapts the response", async () => {
  const captured: { value?: { url: string; init: RequestInit } } = {};
  const result = await requestInnerMeGateway({
    ...base,
    maxTokens: 700,
    temperature: 0.5,
    fetchImpl: async (input, init) => {
      captured.value = { url: String(input), init: init ?? {} };
      return new Response(JSON.stringify({
        ok: true,
        model: "@cf/google/gemma-4-26b-a4b-it",
        content: "Generated copy",
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
      }), { status: 200 });
    },
  });
  const sent = captured.value as { url: string; init: RequestInit } | undefined;
  if (!sent) throw new Error("Gateway fetch was not called.");
  const requestBody = JSON.parse(String(sent.init.body));
  if (sent.init.method !== "POST" ||
      sent.init.redirect !== "error" ||
      (sent.init.headers as Record<string, string>)["x-innerme-gateway-key"] !== base.secret ||
      requestBody.max_tokens !== 700 ||
      requestBody.temperature !== 0.5 ||
      "model" in requestBody) {
    throw new Error("Gateway request contract did not match the expected minimal authenticated payload.");
  }
  if (result.candidates[0].content.parts[0].text !== "Generated copy" ||
      result.usage?.total_tokens !== 30 ||
      result.http_status !== 200) {
    throw new Error("Gateway response was not normalized as expected.");
  }
});

Deno.test("gateway client does not expose upstream error response bodies", async () => {
  let caught = "";
  try {
    await requestInnerMeGateway({
      ...base,
      fetchImpl: async () => new Response("sensitive upstream details", { status: 502 }),
    });
  } catch (error) {
    caught = error instanceof Error ? error.message : "";
  }
  if (caught !== "gateway_http_502" || caught.includes("sensitive")) {
    throw new Error("Expected a bounded status-only upstream error.");
  }
});

Deno.test("gateway client rejects malformed successful responses", async () => {
  let caught = "";
  try {
    await requestInnerMeGateway({
      ...base,
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, content: "" }), { status: 200 }),
    });
  } catch (error) {
    caught = error instanceof Error ? error.message : "";
  }
  if (caught !== "gateway_response_invalid") {
    throw new Error("Expected malformed response rejection.");
  }
});


Deno.test("gateway auth probe verifies the shared secret without invoking inference", async () => {
  const captured: { init?: RequestInit } = {};
  const result = await checkInnerMeGatewayAuthentication({
    endpoint: base.endpoint,
    secret: base.secret,
    fetchImpl: async (_input, init) => {
      captured.init = init;
      return new Response(JSON.stringify({
        error: "invalid_request",
        message: "Request body must contain messages.",
      }), { status: 400 });
    },
  });

  const init = captured.init;
  if (!init) throw new Error("Gateway auth probe did not send a request.");
  if (
    init.method !== "POST" ||
    init.redirect !== "error" ||
    (init.headers as Record<string, string>)["x-innerme-gateway-key"] !== base.secret ||
    String(init.body) !== "{}"
  ) {
    throw new Error("Gateway auth probe did not send the expected empty authenticated request.");
  }
  if (
    result.authenticated !== true ||
    result.http_status !== 400 ||
    result.inference_started !== false
  ) {
    throw new Error("Expected the Worker to authenticate the request and reject its payload before inference.");
  }
});

Deno.test("gateway auth probe treats an HTTP 401 as a rejected shared secret", async () => {
  const result = await checkInnerMeGatewayAuthentication({
    endpoint: base.endpoint,
    secret: base.secret,
    fetchImpl: async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
  });
  if (result.authenticated !== false || result.http_status !== 401 || result.inference_started !== false) {
    throw new Error("Expected an unauthenticated probe result without inference.");
  }
});

Deno.test("gateway auth probe rejects non-HTTPS endpoints and short secrets before fetch", async () => {
  let called = false;
  let insecureError = "";
  let shortSecretError = "";
  try {
    await checkInnerMeGatewayAuthentication({
      endpoint: "http://gateway.example",
      secret: base.secret,
      fetchImpl: async () => { called = true; return new Response("{}"); },
    });
  } catch (error) {
    insecureError = error instanceof Error ? error.message : "";
  }
  try {
    await checkInnerMeGatewayAuthentication({
      endpoint: base.endpoint,
      secret: "short",
      fetchImpl: async () => { called = true; return new Response("{}"); },
    });
  } catch (error) {
    shortSecretError = error instanceof Error ? error.message : "";
  }
  if (
    insecureError !== "gateway_endpoint_must_use_https" ||
    shortSecretError !== "gateway_secret_missing_or_invalid" ||
    called
  ) {
    throw new Error("Expected endpoint and secret validation before network access.");
  }
});
