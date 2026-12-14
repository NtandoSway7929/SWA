# InnerMe AI Gateway (staging)

This Worker is an isolated staging proof of concept. The feature branch routes eligible standalone copywriting requests through the authenticated Worker adapter. Production Supabase has not been deployed or modified.

## Current deployment state

- Cloudflare script: `innerme-ai-gateway-staging`
- Runtime: Cloudflare Workers with the native `AI` binding
- Fixed model in the Worker: `@cf/google/gemma-4-26b-a4b-it`
- The Supabase provider constant and active quota allowlist are aligned to the same model by migration `20261214104833_innerme_gateway_gemma_model_alignment.sql`.
- The `workers.dev` endpoint is enabled for server-to-server use; preview URLs remain disabled.
- The shared gateway secret is configured in Cloudflare and the isolated Supabase test project. The authenticated empty-body probe confirmed the secret and stopped at request validation before inference.
- Worker observability, logs and traces remain disabled. The Worker does not log or persist prompt/completion content.
- Supabase caller: `supabase/functions/swayphics-ai/innerme-gateway-client.ts` routes only eligible standalone copywriting requests through this authenticated gateway after quota reservation.
- The existing Gemini copywriting fallback remains bounded and guarded. The broader workspace fallback still uses its separate existing direct Cloudflare path.
- Billing gate: the account's Workers Free/Paid plan and remaining daily Neuron allowance have not been verified. No live inference has been run.
- The Supabase daily request-count limit (100 Cloudflare requests, each capped at 8,000 request bytes) is an application guard, not a Neuron allowance or dollar-cost cap.
- CI: validation run #907 and authenticated runtime smoke run #271 passed. Yoco disposable QA run #1240 also passed.
- Production Supabase and production traffic remain unchanged. PR #442 is still a draft and unmerged.

## Local tests

Run `npm test` for the isolated Worker/client package tests. The production Supabase adapter is tested with `deno test --no-lock supabase/functions/swayphics-ai/innerme-gateway-client.test.ts`. Tests mock the AI binding or fetch. These tests do not make billable inference requests. The feature-branch CI run passed all five Supabase gateway-client tests and all seven Worker tests using mocked fetch/AI bindings; no billable inference was made.

## Current staging verification and activation gate

1. The Worker endpoint and both server-side secret configurations are already in place for the isolated test project.
2. The read-only admin health probe verified Supabase-to-Worker shared-secret authentication without invoking inference.
3. Keep prompts and the shared secret out of browser code, logs and committed files.
4. Run a live model request only after the Workers billing plan and daily Neuron allowance have been confirmed.

The feature branch routes only eligible standalone copywriting requests through the gateway after the existing Supabase quota reservation. The bounded Gemini copywriting fallback remains in place. The broader workspace fallback still uses its existing direct Cloudflare path and has not been modified. The production Supabase function has not been changed.

## Request contract

POST JSON with `x-innerme-gateway-key`:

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

Only `system`, `user`, and `assistant` roles are accepted. Model selection is fixed in the Worker. Prompt and completion content are not logged or persisted by Worker code.
