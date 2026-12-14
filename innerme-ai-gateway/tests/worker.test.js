import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/index.js";

const secret = "test-only-innerme-gateway-secret-0123456789";

function request(body, headers = {}, method = "POST") {
  return new Request("https://worker.test/infer", {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: method === "GET" ? undefined : body,
  });
}

test("rejects requests without the gateway secret", async () => {
  const response = await handleRequest(request(JSON.stringify({ messages: [{ role: "user", content: "hi" }] })), { INNERME_GATEWAY_SECRET: secret });
  assert.equal(response.status, 401);
});

test("fails closed when the gateway secret is not configured", async () => {
  const response = await handleRequest(request("{}"), {});
  assert.equal(response.status, 503);
});

test("fails closed when the configured gateway secret is shorter than 32 characters", async () => {
  let called = false;
  const response = await handleRequest(request("{}"), {
    INNERME_GATEWAY_SECRET: "too-short",
    AI: { run: async () => { called = true; return { response: "unexpected" }; } },
  });
  assert.equal(response.status, 503);
  assert.equal(called, false);
});

test("rejects non-POST methods", async () => {
  const response = await handleRequest(request(undefined, {}, "GET"), { INNERME_GATEWAY_SECRET: secret });
  assert.equal(response.status, 405);
});

test("rejects invalid message roles without invoking inference", async () => {
  let called = false;
  const response = await handleRequest(request(JSON.stringify({ messages: [{ role: "tool", content: "x" }] }), { "x-innerme-gateway-key": secret }), {
    INNERME_GATEWAY_SECRET: secret,
    AI: { run: async () => { called = true; return { response: "unexpected" }; } },
  });
  assert.equal(response.status, 400);
  assert.equal(called, false);
});

test("rejects caller-selected models", async () => {
  const response = await handleRequest(request(JSON.stringify({ model: "unapproved", messages: [{ role: "user", content: "hi" }] }), { "x-innerme-gateway-key": secret }), {
    INNERME_GATEWAY_SECRET: secret,
    AI: { run: async () => ({ response: "unexpected" }) },
  });
  assert.equal(response.status, 400);
});

test("forwards request cancellation to the Workers AI binding", async () => {
  const controller = new AbortController();
  const requestWithSignal = new Request("https://worker.test/infer", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-innerme-gateway-key": secret,
    },
    body: JSON.stringify({ messages: [{ role: "user", content: "hello" }] }),
    signal: controller.signal,
  });

  let markStarted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  let cancelled = false;

  const responsePromise = handleRequest(requestWithSignal, {
    INNERME_GATEWAY_SECRET: secret,
    AI: {
      run: async (_model, _input, options) => {
        assert.equal(options.signal, requestWithSignal.signal);
        markStarted();
        return await new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () => {
            cancelled = true;
            reject(new Error("inference_aborted"));
          }, { once: true });
        });
      },
    },
  });

  await started;
  controller.abort();
  const response = await responsePromise;

  assert.equal(cancelled, true);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "inference_failed" });
});

test("invokes the fixed model and normalizes the response", async () => {
  let calledModel;
  const response = await handleRequest(request(JSON.stringify({ messages: [{ role: "user", content: "hello" }], max_tokens: 64 }), { "x-innerme-gateway-key": secret }), {
    INNERME_GATEWAY_SECRET: secret,
    AI: { run: async (model, input) => { calledModel = model; assert.equal(input.max_tokens, 64); return { response: "hello back" }; } },
  });
  assert.equal(response.status, 200);
  assert.equal(calledModel, "@cf/google/gemma-4-26b-a4b-it");
  assert.deepEqual(await response.json(), { ok: true, model: calledModel, content: "hello back", usage: null });
});

test("enforces the 700-token output ceiling before invoking inference", async () => {
  let called = false;
  const response = await handleRequest(request(JSON.stringify({
    messages: [{ role: "user", content: "hello" }],
    max_tokens: 701,
  }), { "x-innerme-gateway-key": secret }), {
    INNERME_GATEWAY_SECRET: secret,
    AI: { run: async () => { called = true; return { response: "unexpected" }; } },
  });
  assert.equal(response.status, 400);
  assert.equal(called, false);
});

test("rejects streamed oversized bodies without a Content-Length header", async () => {
  let cancelled = false;
  let called = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(8 * 1024 + 1)));
    },
    cancel() {
      cancelled = true;
    },
  });
  const streamedRequest = new Request("https://worker.test/infer", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-innerme-gateway-key": secret,
    },
    body,
    duplex: "half",
  });

  const response = await handleRequest(streamedRequest, {
    INNERME_GATEWAY_SECRET: secret,
    AI: { run: async () => { called = true; return { response: "unexpected" }; } },
  });

  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
  assert.equal(called, false);
});

test("rejects oversized declared bodies", async () => {
  const response = await handleRequest(request("{}", { "x-innerme-gateway-key": secret, "content-length": "9000" }), {
    INNERME_GATEWAY_SECRET: secret,
    AI: { run: async () => ({ response: "unexpected" }) },
  });
  assert.equal(response.status, 413);
});
