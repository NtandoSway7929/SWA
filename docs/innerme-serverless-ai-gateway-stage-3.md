# InnerMe serverless AI gateway: Stage 3 design

Status: the isolated Worker is deployed to Cloudflare staging, but its public endpoint remains disabled and no gateway secret is configured. The feature branch now routes eligible standalone copywriting requests through the authenticated Worker adapter. Production Supabase `swayphics-ai` is unchanged; no production deployment or live inference has occurred.

## Objective

Move AI inference behind a dedicated Cloudflare Worker using the native Workers AI binding, while keeping InnerMe's application backend, authentication, authorization, quota reservations, data access, and persistence in Supabase.

This is a provider-integration change, not a migration of InnerMe's application backend.

## Proposed request path

1. The InnerMe client calls the existing Supabase `swayphics-ai` Edge Function.
2. Supabase performs its existing authentication, authorization, request validation, context selection, and database-backed quota reservation.
3. For a request explicitly routed to Workers AI, Supabase sends a compact inference payload to a dedicated Cloudflare Worker over HTTPS.
4. The Worker authenticates the server-to-server request using a dedicated shared secret stored only as a Cloudflare Worker secret and a Supabase Edge Function secret.
5. The Worker validates the method, content type, body size, message roles, message count, fixed model, and generation limits.
6. The Worker invokes the configured model using its native `env.AI.run(model, input)` binding. No Cloudflare account API token is required in the application code for this binding.
7. The Worker returns a normalized response to Supabase. Supabase remains responsible for InnerMe's existing response handling, telemetry, quota accounting, and client response.

## Proposed component boundaries

### Supabase remains authoritative for

- User and administrator authentication and authorization.
- InnerMe conversation and workspace access.
- Data retrieval and selection of permitted context.
- Existing provider quota reservations and usage accounting.
- Provider routing policy and fallback decisions.
- Application-level telemetry and error handling.
- All persistent InnerMe data.

### Cloudflare Worker is limited to

- Server-to-server request authentication.
- Strict payload and model validation.
- Invocation of Workers AI through the native binding.
- Response normalization and bounded error mapping.
- Minimal operational metadata logging.

The Worker must not receive Supabase service-role credentials, database connection strings, full workspace records, or unrelated user data. It must not become a second application backend.

## Authentication and privacy requirements

- Use a dedicated high-entropy gateway secret, distinct from Supabase keys and Cloudflare dashboard credentials.
- Store the secret only in Supabase Edge Function secrets and Cloudflare Worker secrets.
- Never expose the gateway secret to the browser, repository, build output, or logs.
- Require HTTPS, POST, JSON content type, and constant-time secret comparison where supported.
- Reject missing or invalid authentication before parsing or forwarding inference requests.
- Apply strict request-body, message-count, per-message length, output-token, and execution-time bounds.
- Use an explicit model allowlist; never accept a caller-supplied arbitrary model identifier.
- Do not enable prompt/response logging, caching, or persistence in the Worker.
- Avoid AI Gateway logging during the first privacy-sensitive proof of concept. Cloudflare documents that AI Gateway logs can include prompts and responses; this must be treated as a separate privacy decision.
- Cloudflare states that standard Workers AI inference inputs and outputs are not retained after processing and are not used to train its models, subject to documented exceptions. Reconfirm current terms before production use.

## Model and response compatibility

The existing InnerMe routing module identifies `@cf/meta/llama-3.1-8b-instruct-fp8` as the current Cloudflare model for the restricted writing route.

The proof of concept should initially test that same model, rather than silently changing model quality or behaviour. The Worker should use the Workers AI chat-completions-compatible input shape supported by `env.AI.run()` and normalize the returned content into a small, versioned internal response contract.

Do not assume that all Workers AI models support identical message roles, tool calling, JSON output, streaming, or context lengths. The first proof of concept should support non-streaming text chat only. Tool calls, multimodal inputs, and streaming remain out of scope until separately tested.

## Quotas and cost controls

- Preserve Supabase's existing `innerme_reserve_provider_quota` reservation as the application-level gate.
- Add a distinct Cloudflare-side safety limit if required, but do not create a second source of truth for user entitlements.
- Set conservative model output limits and reject oversized payloads before inference.
- Treat Cloudflare's published free Neuron allocation as a provider allowance, not a guaranteed per-user quota.
- Record provider, model, latency, status, and measured usage where available, without recording prompt or response content.
- Do not enable automatic paid overage or upgrade billing as part of this proof of concept.
- Return a clear quota-exhausted response; do not silently switch to a paid provider.

## Failure behaviour

- Authentication failure: reject without inference.
- Invalid or oversized request: reject without inference.
- Unsupported model or input: reject without inference.
- Provider quota exhaustion: return a retryable, explicit quota error.
- Provider timeout or service error: return a bounded, non-sensitive error to Supabase.
- The Worker itself does not implement provider fallback. For eligible copywriting, the existing Supabase-controlled bounded Gemini fallback remains in place after a gateway failure or unavailable gateway. The broader workspace fallback is unchanged.

## Validation plan

### Static validation (safe without Cloudflare credentials)

- Type-check Worker request/response contracts.
- Unit-test authentication rejection, body-size limits, malformed JSON, role validation, fixed-model enforcement, generation bounds, error mapping, and response normalization.
- Confirm the Supabase caller sends only the minimal inference payload and never forwards service-role credentials or unrelated workspace context.
- Confirm the existing Gemini copywriting fallback and existing Supabase quota guard remain unchanged; keep the broader workspace fallback untouched.
- Confirm the Worker has no browser-facing CORS policy and no public unauthenticated inference route.

### Remote validation (requires explicit account access and may consume Neurons)

- [x] Upload the Worker to the non-production name `innerme-ai-gateway-staging` with the native AI binding.
- [x] Keep the `workers.dev` endpoint disabled by default.
- [x] Integrate the authenticated gateway client into the feature-branch restricted writing route; preserve quota reservation and Gemini fallback.
- [x] Run CI mocked gateway-client and Worker tests successfully.
- [ ] Configure a dedicated temporary gateway secret.
- [ ] Enable the endpoint only after authentication is configured.
- Make a small, explicitly approved number of test inferences using the current Cloudflare model.
- Measure response quality against representative InnerMe requests, latency, error rate, and Neuron consumption.
- Verify no prompts or completions appear in Worker logs, AI Gateway logs, or telemetry.
- Remove test secrets and the test Worker if the proof of concept is not approved.

## Acceptance criteria

The proof of concept is successful only if:

1. Supabase can call the Worker securely without exposing Cloudflare API tokens in Supabase or browser code.
2. The Worker invokes Workers AI through `env.AI.run()`.
3. Existing Supabase authentication, permissions, quota reservation, and persistence remain authoritative.
4. Unauthorized, malformed, oversized, and quota-exhausted requests do not trigger inference.
5. Response quality is acceptable for InnerMe's actual use cases.
6. Cost and usage are observable without collecting prompt or response content.
7. The existing bounded Gemini copywriting fallback remains controlled by Supabase; the broader workspace fallback is not changed.

## Current validation status and caveats

Cloudflare's current documentation confirms the Workers AI binding is configured in Worker configuration and exposed as `env.AI`. Local development with a remote AI binding would still send inference to Cloudflare and incur normal usage, so CI tests mock the binding and do not call live inference.

The staging Worker was uploaded and then updated through the Cloudflare API with the current 700-token contract, temperature support, and optional provider usage metadata. Worker observability and Logpush remain disabled. The Worker has no configured secret, no routes, and the account's workers.dev hostname is not enabled for this script. CI successfully completed the mocked gateway-client and Worker tests and type-checked the checked-in Edge Function source. The overall Edge Function workflow subsequently failed only at its separate remote health-check step because the configured isolated test hostname `ofqofhnlzbouclvvrmzd.supabase.co` did not resolve in the runner; this is not a gateway test failure. The separate authenticated runtime smoke test failed for the same DNS resolution problem before reaching the test endpoint. The feature branch integrates the gateway client into the restricted standalone copywriting route, preserving the existing Supabase quota reservation and bounded Gemini fallback. The broader workspace fallback remains on its existing direct Cloudflare route. Production Supabase remains unchanged. No gateway secret has been configured and no live inference has been run.

## References

- Cloudflare Workers AI bindings: https://developers.cloudflare.com/workers-ai/configuration/bindings/
- Workers AI getting started: https://developers.cloudflare.com/workers-ai/get-started/workers-wrangler/
- Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- AI Gateway logging: https://developers.cloudflare.com/ai-gateway/observability/logging/
