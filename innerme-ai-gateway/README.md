# InnerMe AI Gateway (staging)

This Worker is an isolated staging proof of concept. The feature branch now contains a server-side adapter integration in the restricted copywriting route, but that branch has not been deployed to Supabase production.

## Current deployment state

- Cloudflare script: `innerme-ai-gateway-staging`
- Runtime: Cloudflare Workers with native `AI` binding
- Model allowlist: `@cf/meta/llama-3.1-8b-instruct-fp8`
- Worker observability and Logpush: disabled at upload
- workers.dev public subdomain: intentionally disabled until server-to-server authentication is configured
- Gateway secret: not configured yet; the Worker fails closed with HTTP 503 when absent
- Supabase caller: `supabase/functions/swayphics-ai/innerme-gateway-client.ts` is imported by the feature-branch Edge Function; the change is not deployed
- Production traffic: unchanged

## Local tests

Run `npm test` for the isolated Worker/client package tests. The production Supabase adapter is tested with `deno test --no-lock supabase/functions/swayphics-ai/innerme-gateway-client.test.ts`. Tests mock the AI binding or fetch. These tests do not make billable inference requests. The feature-branch CI run passed all five Supabase gateway-client tests and all seven Worker tests using mocked fetch/AI bindings; no billable inference was made.

## Enable staging access safely

1. Generate a high-entropy random secret (at least 32 random bytes).
2. Store it as the Cloudflare Worker secret `INNERME_GATEWAY_SECRET`.
3. Store the exact same value as a Supabase Edge Function secret named `INNERME_GATEWAY_SECRET`.
4. Only then enable the Worker on workers.dev and record its HTTPS URL in the Supabase function configuration.
5. Test the gateway with a single non-sensitive request from a controlled server-side caller.
6. Do not add the gateway URL or secret to browser code.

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
  "model": "@cf/meta/llama-3.1-8b-instruct-fp8",
  "content": "..."
}
```

Only `system`, `user`, and `assistant` roles are accepted. Model selection is fixed in the Worker. Prompt and completion content are not logged or persisted by Worker code.
