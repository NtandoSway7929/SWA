import test from "node:test";
import assert from "node:assert/strict";
import { requestInnerMeGateway } from "../src/client.js";

const base = {
  endpoint: "https://gateway.example.workers.dev/infer",
  secret: "a".repeat(48),
  messages: [{ role: "user", content: "test prompt" }],
};

test("requires HTTPS endpoint", async () => {
  await assert.rejects(
    requestInnerMeGateway({ ...base, endpoint: "http://gateway.example/infer" }),
    /gateway_endpoint_must_use_https/,
  );
});

test("requires a sufficiently long server secret", async () => {
  await assert.rejects(
    requestInnerMeGateway({ ...base, secret: "short" }),
    /gateway_secret_missing_or_invalid/,
  );
});

test("sends the authenticated fixed-contract request and adapts the response", async () => {
  let captured;
  const result = await requestInnerMeGateway({
    ...base,
    maxTokens: 128,
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ ok: true, model: "@cf/meta/llama-3.1-8b-instruct-fp8", content: "Generated copy" }), { status: 200 });
    },
  });
  assert.equal(captured.init.method, "POST");
  assert.equal(captured.init.redirect, "error");
  assert.equal(captured.init.headers["x-innerme-gateway-key"], base.secret);
  assert.equal(JSON.parse(captured.init.body).max_tokens, 128);
  assert.deepEqual(result.candidates[0].content.parts, [{ text: "Generated copy" }]);
});

test("does not expose upstream error bodies", async () => {
  await assert.rejects(
    requestInnerMeGateway({
      ...base,
      fetchImpl: async () => new Response("sensitive upstream detail", { status: 502 }),
    }),
    /gateway_http_502/,
  );
});

test("rejects malformed successful responses", async () => {
  await assert.rejects(
    requestInnerMeGateway({
      ...base,
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, content: "" }), { status: 200 }),
    }),
    /gateway_response_invalid/,
  );
});
