# InnerMe AI Gateway (staging)

This Worker is an isolated staging proof of concept. The feature branch routes eligible standalone copywriting requests through the authenticated Worker adapter. Production Supabase has not been deployed or modified.

## Current deployment state

- Cloudflare script: `innerme-ai-gateway-staging`
- Runtime: Cloudflare Workers with native `AI` binding
- Feature-branch model allowlist: `@cf/google/gemma-4-26b-a4b-it` (Cloudflare's recommended smaller-model replacement for the deprecated Llama 3.1 FP8 model)
- Deployed Worker script: not yet refreshed to the new model; keep it unexposed and update the script before activation
- Worker observability and Logpush: disabled at upload
- workers.dev public subdomain: intentionally disabled until server-to-server authentication is configured
- Gateway secret: not configured; the Worker fails closed with HTTP 503 when absent
- Cost boundary: Cloudflare Workers AI Free includes up to 10,000 Neurons per day; on the Free plan, operations beyond the free allocation fail rather than incur overage charges. Keep this POC within the free allocation and do not enable a paid plan
- Supabase caller: `supabase/functions/swayphics-ai/innerme-gateway-client.ts` is integrated into the feature-branch restricted writing route
- Existing Supabase quota reservation and Gemini copywriting fallback: preserved
- Broader workspace fallback: unchanged and still uses its existing direct Cloudflare path
- CI: mocked Worker and gateway-client tests passed; Edge Function type-check passed; authenticated runtime smoke test passed on 13 Dec 2026 (run #267), including a read-only health check of all 13 operational collections
- Production traffic: unchanged

## Local tests

Run `npm test` for the isolated Worker/client package tests. The production Supabase adapter is tested with `deno test --no-lock supabase/functions/swayphics-ai/innerme-gateway-client.test.ts`. Tests mock the AI binding or fetch. These tests do not make billable inference requests. The feature-branch CI run passed all five Supabase gateway-client tests and all seven Worker tests using mocked fetch/AI bindings; no billable inference was made.

## Enable staging access safely

1. Generate a high-entropy random secret (at least 32 random bytes) locally; never paste it into chat or commit it.
2. Store it as the Cloudflare Worker secret `INNERME_GATEWAY_SECRET`.
3. Store the exact same value as a Supabase Edge Function secret named `INNERME_GATEWAY_SECRET`.
4. Only then enable the Worker on workers.dev and record its HTTPS URL in the Supabase function configuration.
5. Configure `INNERME_GATEWAY_URL` and `INNERME_GATEWAY_SECRET` in the Supabase Edge Function only after the Worker secret is set and the endpoint is enabled.
6. Test the gateway with a single non-sensitive request from a controlled server-side caller.
7. Do not add the gateway URL or secret to browser code.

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
