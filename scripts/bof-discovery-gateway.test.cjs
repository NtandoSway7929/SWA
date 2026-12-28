import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/workers/bof-discovery-gateway/src/index.js";

const env = { BOF_DISCOVERY_ENABLED: "false" };

test("health exposes disabled status without provider credentials", async () => {
  const response = await worker.fetch(new Request("https://bof-api.example/health"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.live_discovery_enabled, false);
});

test("discovery is disabled by default", async () => {
  const response = await worker.fetch(new Request("https://bof-api.example/v1/discover", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: "plumber", location: "Pretoria" })
  }), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "provider_execution_disabled");
});

test("rejects unapproved browser origins", async () => {
  const response = await worker.fetch(new Request("https://bof-api.example/health", {
    headers: { origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 403);
});

test("unknown routes are not exposed", async () => {
  const response = await worker.fetch(new Request("https://bof-api.example/admin"), env);
  assert.equal(response.status, 404);
});
