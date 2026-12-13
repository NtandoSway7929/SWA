import test from "node:test";
import assert from "node:assert/strict";
import { requestInnerMeGateway } from "./innerme-gateway-client.ts";

const base = {
  endpoint: "https://gateway.example.workers.dev/infer",
  secret: "s".repeat(48),
  messages: [{ role: "system", content: "System" }, { role: "user", content: "Write a short caption" }],
};

test("rejects non-HTTPS gateway endpoints", async () => {
  await assert.rejects(requestInnerMeGateway({ ...base, endpoint: "http://gateway.example" }), /gateway_endpoint_must_use_https/);
});

test("rejects missing or short shared secrets", async () => {
  await assert.rejects(requestInnerMeGateway({ ...base, secret: "short" }), /gateway_secret_missing_or_invalid/);
});

test("rejects token limits outside the Worker contract", async () => {
  await assert.rejects(requestInnerMeGateway({ ...base, maxTokens: 701 }), /gateway_max_tokens_invalid/);
});

test("sends authenticated bounded request and normalizes response", async () => {
  let captured;
  const result = await requestInnerMeGateway({
    ...base, maxTokens: 700, temperature: 0.5,
    fetchImpl: async (url, init) => {
      captured = { url: String(url), init };
      return new Response(JSON.stringify({
        ok: true, model: "@cf/meta/llama-3.1-8b-instruct-fp8", content: "Generated copy",
        usage: { prompt_tokens: 12, completion_tokens: 20, total_tokens: 32 },
      }), { status: 200 });
    },
  });
  assert.ok(captured);
  assert.equal(captured.init.method, "POST");
  assert.equal(new Headers(captured.init.headers).get("x-innerme-gateway-key"), base.secret);
  const body = JSON.parse(String(captured.init.body));
  assert.equal(body.max_tokens, 700);
  assert.equal(body.temperature, 0.5);
  assert.equal("model" in body, false);
  assert.equal(result.http_status, 200);
  assert.equal(result.usage?.total_tokens, 32);
  assert.deepEqual(result.candidates[0].content.parts, [{ text: "Generated copy" }]);
});

test("does not expose upstream error bodies", async () => {
  await assert.rejects(requestInnerMeGateway({
    ...base, fetchImpl: async () => new Response("private upstream details", { status: 502 }),
  }), /gateway_http_502/);
});

test("rejects malformed successful responses", async () => {
  await assert.rejects(requestInnerMeGateway({
    ...base, fetchImpl: async () => new Response(JSON.stringify({ ok: true, content: "" }), { status: 200 }),
  }), /gateway_response_invalid/);
});
