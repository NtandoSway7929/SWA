# InnerMe serverless AI gateway: Stage 3 design

**Status (14 December 2026):** The isolated Cloudflare Worker `innerme-ai-gateway-staging` is deployed with its authenticated `workers.dev` endpoint and native AI binding. The active deployment is version `344596fc-1a89-4718-bca7-45dfd40517fd`, created at 12:03:12 UTC and serving 100% of staging traffic. Its deployed module matches the checked-in feature-branch Worker source exactly. The `AI` and `INNERME_GATEWAY_SECRET` bindings remain configured; preview URLs, Logpush, logs, traces and observability are disabled. The Worker enforces a 32-character minimum for its configured gateway secret and reads request bodies through a bounded 8 KiB stream reader, cancelling oversized requests before JSON parsing.

Authenticated runtime smoke #295 passed after this Worker deployment. It confirmed Supabase-to-Worker shared-secret authentication, expected HTTP 400 rejection of the deliberately empty request, and `inference_started: false`; the workflow explicitly confirmed that no Neurons were consumed. It also completed the read-only health check of all 13 operational workspace collections and the database aggregate without query failures. No live model inference has occurred. Production Supabase `swayphics-ai` and production traffic are unchanged. PR #442 remains open and draft.

The model-alignment migration `20261214104833_innerme_gateway_gemma_model_alignment.sql` and follow-up null-model guard `20261214115757_innerme_gateway_quota_null_model_guard.sql` are applied only to the isolated `Swayphics InnerMe Test` project. Read-only SQL probes confirmed null Cloudflare and Gemini model values both return `allowed: false`, `reason: model_not_approved`, and `used: 0`, without reserving quota. Gateway code/test commit `796f27f` passed InnerMe validation #948, including the streamed-body Worker regression. On current PR head `865e5c8`, InnerMe validation #950, authenticated runtime smoke #295, site validation #3801 and email/push #1411 passed. Paystack #540 passed both checks. Yoco disposable QA #1284 has passed Deno and PostgreSQL grammar checks; the disposable Supabase migration/SQL scenario remains in progress.

## Objective

Move only eligible, low-risk copywriting inference behind a dedicated Cloudflare Worker using the native Workers AI binding, while keeping InnerMe's application backend, authentication, authorization, quota reservations, data access, fallback decisions and persistence in Supabase.

This is a provider-integration change, not a migration of InnerMe's application backend.

## Current request path

1. The InnerMe client calls the existing Supabase `swayphics-ai` Edge Function.
2. Supabase performs its existing authentication, authorization, request validation, context selection and database-backed quota reservation.
3. Only eligible standalone copywriting requests, without conversation history or focused workspace records, may use the isolated gateway.
4. Supabase sends a compact inference payload to the Worker over HTTPS, using a dedicated shared secret stored only as server-side secrets.
5. The Worker checks the configured secret is present and at least 32 characters, authenticates the request, and validates method, content type, body size, message roles/count/length, output-token ceiling and temperature.
6. The Worker invokes the fixed model through its native `env.AI.run(model, input)` binding. It does not accept a caller-selected model.
7. The Worker returns normalized text and optional usage metadata to Supabase. Supabase remains responsible for application response handling, telemetry, quota accounting and client response.
8. If the gateway fails, the bounded, quota-guarded Gemini copywriting fallback remains controlled by Supabase. The broader workspace fallback is still on its separate existing direct Cloudflare route and is outside this change.

## Component boundaries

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
- Strict payload, model and generation-limit validation.
- Invocation of Workers AI through the native binding.
- Response normalization and bounded error mapping.

The Worker must not receive Supabase service-role credentials, database connection strings, full workspace records or unrelated user data. It must not become a second application backend.

## Authentication and privacy requirements

- Use a dedicated high-entropy gateway secret, distinct from Supabase keys and Cloudflare dashboard credentials.
- Store the secret only in Supabase Edge Function secrets and the Cloudflare Worker secret binding.
- Enforce a minimum secret length of 32 characters in both the Worker and authenticated server-side clients.
- Never expose the secret to browser code, repository files, build output or logs.
- Require HTTPS, POST, JSON content type and constant-time secret comparison where supported.
- Reject missing or invalid authentication before parsing or forwarding inference requests.
- Enforce the 8 KiB request-body limit while streaming the body; `Content-Length` is only an early-rejection hint and never the sole size check. Cancel the stream as soon as the byte limit is exceeded, before JSON parsing or inference.
- Apply strict message-count, per-message length, output-token and execution-time bounds.
- Use an explicit model allowlist; never accept a caller-supplied arbitrary model identifier.
- Do not enable prompt/response logging, caching or persistence in the Worker.
- Keep Worker logs, traces, observability and Logpush disabled during the proof of concept.
- Supabase usage telemetry stores provider/routing metadata, status, latency and token counts where available; it deliberately excludes prompts, answers, workspace records and secrets.
- Confirm Cloudflare's current data-use and retention terms before production approval. Do not treat a provider's general data policy as a substitute for reviewing the account's actual configuration.

## Model and response compatibility

The Worker and active Supabase quota allowlist are pinned to `@cf/google/gemma-4-26b-a4b-it`. The previous Llama 3.1 model identifier remains only in historical migrations; it is no longer the active model for this gateway route.

The Worker uses the Workers AI chat message shape and normalizes either the provider's `response` field or chat-completions-style choice content into a compact response contract. Optional usage metadata is returned when present.

The Worker accepts only `system`, `user` and `assistant` roles; caller model selection and tool messages are rejected. Tool calls, multimodal inputs and streaming remain out of scope until separately designed and tested. No live inference has been run, so response quality, latency and real Neuron consumption have not been measured.

## Quotas and cost controls

- Preserve Supabase's existing `innerme_reserve_provider_quota` reservation as the application-level request gate.
- The active Cloudflare reservation allows at most 100 requests per UTC day, with a maximum serialized request size of 8,000 bytes.
- The existing Gemini guard allows at most 40 requests per UTC day, with a 24,000-byte request cap.
- The Worker independently caps the body at 8 KiB, messages at 12, each message at 4,000 characters, combined message content at 12,000 characters, and output at 700 tokens.
- These request-count and payload limits are not a Cloudflare Neuron meter, dollar-cost cap or guarantee of a free allowance.
- Treat Cloudflare's published free Neuron allocation as a provider allowance, not a guaranteed per-user quota.
- Record provider, model, latency, status and measured usage where available, without recording prompt or response content.
- Do not enable paid overage or change billing as part of this proof of concept.
- Do not run live inference until the account billing plan and available Neuron allowance are verified.

## Failure behaviour

- Missing, short or invalid gateway secret: reject before request parsing/inference.
- Invalid or oversized request: reject without inference.
- Unsupported role, caller-selected model or invalid generation limit: reject without inference.
- Provider quota exhaustion: return an explicit quota error.
- Provider timeout or service error: return a bounded, non-sensitive error to Supabase.
- The Worker does not implement provider fallback. For eligible copywriting, the existing bounded Gemini fallback remains controlled by Supabase after a gateway failure or unavailable gateway. The broader workspace fallback is unchanged.

## Validation plan and current evidence

### Static and CI validation

- [x] Type-check the Worker and checked-in Supabase Edge Function source.
- [x] Test missing and unauthorized secrets, undersized configured secrets, malformed/oversized requests, role validation, fixed-model enforcement, output bounds and response normalization.
- [x] Test the authenticated Supabase and Node gateway clients without provider calls, including HTTPS, redirect rejection and the shared secret not being forwarded after redirects.
- [x] Confirm restricted route selection, quota guards and Gemini fallback using mocked tests.
- [x] Add Worker-only files to the InnerMe CI path filters and explicitly run the Node gateway-client tests.
- [x] Gateway code/test head `796f27f` passed InnerMe validation #948, including the streamed-body Worker regression.
- [x] Current PR head `865e5c8` passed InnerMe validation #950 and authenticated runtime smoke #295.
- [x] Site validation #3801 and email/push validation #1411 passed on current PR head.
- [x] Paystack QA #540 passed its PostgreSQL provider-isolation and live integration jobs.
- [ ] Yoco disposable QA #1284: Deno formatting/type/tests and PostgreSQL grammar checks passed; disposable Supabase migration and SQL scenarios are still running.

### Remote staging validation

- [x] Upload the Worker to the non-production name `innerme-ai-gateway-staging` with its native AI binding.
- [x] Enable the `workers.dev` endpoint only after the secret was configured; preview URLs remain disabled.
- [x] Configure the dedicated shared secret in Cloudflare and the isolated InnerMe Test Supabase project.
- [x] Integrate the authenticated gateway client into the feature-branch restricted writing route; preserve quota reservation and Gemini fallback.
- [x] Apply the forward-only Gemma model-alignment migration only to the isolated InnerMe Test project.
- [x] Apply the follow-up null-model quota-guard migration only to InnerMe Test.
- [x] Probe both Cloudflare and Gemini quota branches with a null model; both fail closed with `used: 0` and do not reserve quota.
- [x] Deploy the Worker-side 32-character minimum-secret check and verify Cloudflare retained the AI and secret-text bindings.
- [x] Deploy the streamed 8 KiB request-body cap using a content-only update that preserved existing bindings.
- [x] Retrieve the deployed Worker module and compare it byte-for-byte with the checked-in feature-branch Worker source.
- [x] Pass the authenticated, read-only, empty-body gateway probe after the latest Worker upload; run #295 confirms the Supabase shared secret authenticates and the Worker rejects before inference.
- [ ] Confirm the Cloudflare account's Workers Free/Paid plan and available Neuron allowance.
- [ ] Only after the billing check, consider a small, explicitly approved number of non-sensitive staging inferences.
- [ ] Measure response quality against representative InnerMe requests, latency, error rate and Neuron consumption.
- [ ] Verify prompt/completion absence in operational logs and telemetry during the approved inference test.
- [ ] Remove test secrets and the test Worker if the proof of concept is not approved.

### Important staging facts

- Supabase `swayphics-ai` is deployed to the isolated InnerMe Test project as version 52. The active provider quota function includes both `20261214104833_innerme_gateway_gemma_model_alignment.sql` and `20261214115757_innerme_gateway_quota_null_model_guard.sql`.
- Cloudflare confirms the latest staging Worker version is deployed at 100%, with `AI` and `INNERME_GATEWAY_SECRET` bindings retained and its `workers.dev` endpoint enabled.
- Cloudflare Logpush, logs, traces, observability and preview URLs are disabled.
- The connected Cloudflare billable-usage API returned HTTP 403 because the credential lacks Billing Read permission. Analytics is telemetry, not a billing meter.
- No Workers AI inference has been run, so no Neuron usage, model quality or live latency result is claimed.
- Production Supabase, production secrets, production database and production traffic routing have not been changed.
- PR #442 remains open, draft and unmerged.

## References

- Cloudflare Workers AI bindings: https://developers.cloudflare.com/workers-ai/configuration/bindings/
- Workers AI getting started: https://developers.cloudflare.com/workers-ai/get-started/workers-wrangler/
- Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- AI Gateway logging: https://developers.cloudflare.com/ai-gateway/observability/logging/
