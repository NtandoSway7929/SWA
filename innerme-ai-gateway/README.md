# InnerMe AI Gateway (staging)

This Worker is an isolated staging proof of concept. The feature branch routes only eligible standalone copywriting requests through the authenticated Worker adapter. Production Supabase has not been deployed or modified.

## Current deployment state (14 December 2026)

- Cloudflare script: `innerme-ai-gateway-staging`.
- Runtime: Cloudflare Workers with the native `AI` binding.
- Fixed model: `@cf/google/gemma-4-26b-a4b-it`.
- The Supabase provider constant and active quota allowlist are aligned to the same model by migration `20261214104833_innerme_gateway_gemma_model_alignment.sql`. This migration was applied only to the isolated `Swayphics InnerMe Test` project.
- Follow-up migration `20261214115757_innerme_gateway_quota_null_model_guard.sql` was also applied only to InnerMe Test. It rejects null Cloudflare and Gemini model identifiers before quota reservation.
- The `workers.dev` endpoint is enabled for server-to-server use; preview URLs remain disabled.
- Cloudflare confirms the deployed bindings are `AI` and `INNERME_GATEWAY_SECRET` (secret-text binding). The secret value is not stored in the repository.
- The Worker rejects a missing or shorter-than-32-character configured secret before request parsing. The authenticated server-side clients enforce the same minimum.
- Worker logs, traces, observability and Logpush remain disabled. Worker source does not log or persist prompt/completion content.
- The latest staging Worker upload retained both binding types. Authenticated runtime smoke #286 passed after the upload. It confirmed Supabase-to-Worker authentication and invalid-payload rejection before inference. No live model invocation occurred.
- Supabase Edge Function `swayphics-ai` is deployed to the isolated test project as version 52. The feature-branch caller routes only eligible standalone copywriting requests through the gateway after the existing quota reservation.
- The bounded Gemini copywriting fallback remains in place. The broader workspace fallback still uses its separate existing direct Cloudflare path.
- Supabase's application guard allows at most 100 Cloudflare requests per UTC day and 8,000 request bytes per request. This is not a Cloudflare Neuron allowance or a dollar-cost cap.
- The Gemini guard remains capped at 40 requests per UTC day and 24,000 request bytes per request.
- The account's Workers Free/Paid billing plan and remaining Neuron allowance have not been verified. No live inference has been run; model quality, latency and actual Neuron use are therefore unmeasured.
- The account billable-usage API returned HTTP 403 because the connected credential lacks Billing Read permission. Cloudflare analytics is telemetry, not a billing meter.
- Gateway code/test commit `3327c87` passed InnerMe validation #944, authenticated test-admin smoke #289, Paystack #533, site validation #3792, email/push #1404 and Yoco disposable QA #1277. Yoco completed all three jobs, including its disposable Supabase migration and SQL scenarios. The later commits on the feature branch only refresh these handover documents.
- PR #442 remains open, draft and unmerged. Production Supabase and production traffic remain unchanged.

## Local tests

Run `npm test` from this directory for the isolated Worker and Node-client tests. The Supabase gateway adapter is tested with:

```sh
deno test --no-lock supabase/functions/swayphics-ai/innerme-gateway-client.test.ts
```

The tests mock the AI binding or fetch. They do not make billable inference requests. CI run #944 passed the Supabase gateway-client, Worker and Node-client test steps, including the minimum-secret-length and null-model quota regression tests.

## Staging activation gate

1. Confirm the account's Workers billing plan and available daily Neuron allowance/usage in the Cloudflare dashboard.
2. Only after that billing check, consider a single explicitly approved, non-sensitive staging inference.
3. Measure quality, latency, failures and Neuron consumption; inspect provider fallback and quota accounting. Do not use production traffic for this test.

The existing Supabase quota reservation remains authoritative for application requests. The bounded Gemini fallback remains controlled by Supabase. The broader workspace fallback and production Supabase function are unchanged.

## Request contract

POST JSON with `x-innerme-gateway-key`. The shared secret must be at least 32 characters and must remain server-side.

```json
{
  "messages": [
    { "role": "user", "content": "A non-sensitive test prompt" }
  ],
  "max_tokens": 700,
  "temperature": 0.5
}
```

Successful response:

```json
{
  "ok": true,
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "content": "...",
  "usage": null
}
```

Only `system`, `user`, and `assistant` roles are accepted. Model selection is fixed in the Worker. Requests are capped at 8 KiB, 12 messages, 4,000 characters per message and 12,000 total message characters. Output is capped at 700 tokens. The Worker returns normalized response content and optional provider usage metadata.
