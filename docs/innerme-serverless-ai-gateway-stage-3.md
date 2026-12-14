# InnerMe serverless AI gateway: Stage 3 design

> **Current status update — 14 December 2026, 15:38 SAST**  
> The last fully validated implementation/documentation head before this status-note refresh was `e8fc4bd031a8f0fc207a718358b7882807b47320`. All six GitHub Actions pull-request workflows passed against that exact head: InnerMe #976, Paystack #566, Yoco #1312, site #3843, authenticated runtime smoke #323, and email/push #1443. The subsequent commits in this status-note refresh change documentation only; their exact-head workflow results must be checked separately. PR #442 remains open, draft and unmerged. No inference has been run and no production resources or traffic have been changed.  
>
> **Release gates remain open:** Cloudflare billing plan and available Neurons are not confirmed; the connected billing API access returned HTTP 403. Privacy/POPIA approval, DPA applicability/acceptance, current Workers AI subprocessors and processing locations remain unconfirmed. The pattern-based copywriting screen is not a complete PII/DLP control. Do not run inference or enable production routing until the relevant approvals are documented.  
>
> This status update supersedes older run numbers and branch-head references in the historical implementation notes below. Historical run references are retained as historical evidence, not presented as current-head validation.

**Status (14 December 2026):** The isolated Cloudflare Worker `innerme-ai-gateway-staging` is deployed at 100% of staging traffic as version `a8095769-af63-486b-add5-d789e2d254ae`, deployed at 12:39:37 UTC. The Worker passes `request.signal` to `env.AI.run()`, allowing caller disconnects and the Supabase gateway client's abort timeout to reach the Workers AI binding. Its 8 KiB streamed body ceiling, 32-character secret minimum and fixed Gemma model remain in place. The isolated Supabase Edge Function `swayphics-ai` remains at version 54. Cloudflare confirms the `AI` and server-side secret bindings are present, `workers.dev` is enabled, preview URLs are disabled and Logpush/observability remain off. InnerMe validation #972 and post-deployment authenticated runtime smoke #319 passed; smoke #319 includes the static cancellation-contract guard and read-only shared-secret probe, and stops before inference. Paystack #562, site validation #3831, email/push #1436 and Yoco #1306 also passed on feature head `cccb8cc`; Yoco completed all three jobs. No live model inference has occurred. Production Supabase `swayphics-ai` and production traffic are unchanged. PR #442 remains open, draft and unmerged.

The model-alignment migration `20261214104833_innerme_gateway_gemma_model_alignment.sql` and follow-up null-model guard `20261214115757_innerme_gateway_quota_null_model_guard.sql` are applied only to the isolated `Swayphics InnerMe Test` project. Read-only SQL probes confirmed null Cloudflare and Gemini model values both return `allowed: false`, `reason: model_not_approved`, and `used: 0`, without reserving quota. Gateway code/test head `796f27f` passed InnerMe validation #948, including the streamed-body Worker regression. Routing-policy head `4fa33ac` passed InnerMe validation #958 with the expanded pattern-screening regression tests. On latest PR head `9918ee8`, InnerMe validation #967, authenticated smoke #314, Paystack #557, site validation #3824 and email/push #1431 passed. Yoco disposable QA #1301 passed all three jobs. Yoco disposable QA #1281, #1284, #1287 and #1293 all passed all three jobs, including disposable Supabase migrations, database invariants, webhook lease races and payment/refund transaction scenarios.

## Objective

Move only eligible, low-risk copywriting inference behind a dedicated Cloudflare Worker using the native Workers AI binding, while keeping InnerMe's application backend, authentication, authorization, quota reservations, data access, fallback decisions and persistence in Supabase.

This is a provider-integration change, not a migration of InnerMe's application backend.

## Current request path

1. The InnerMe client calls the existing Supabase `swayphics-ai` Edge Function.
2. Supabase performs its existing authentication, authorization, request validation, context selection and database-backed quota reservation.
3. Only eligible standalone copywriting requests, without conversation history or focused workspace records, may use the isolated gateway.
4. Supabase sends a compact inference payload to the Worker over HTTPS, using a dedicated shared secret stored only as server-side secrets.
5. The Worker checks the configured secret is present and at least 32 characters, authenticates the request, and validates method, content type, body size, message roles/count/length, output-token ceiling and temperature.
6. The Worker invokes the fixed model through its native `env.AI.run(model, input, { signal: request.signal })` binding. The incoming cancellation signal is forwarded to Workers AI; the Worker does not accept a caller-selected model.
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

## Data processing, privacy and model licence review

The Supabase copywriting-route eligibility check is a conservative pattern heuristic, not a full PII/DLP classifier. It rejects detected email addresses, South African phone-like formats, explicit `+`/`00` international phone formats, 13-digit identifier patterns, 13–19 digit payment-card-like sequences and selected sensitive-identifier/business terms. It cannot reliably detect personal names, arbitrary free-form identifiers, every address or every national phone format. Passing the check does not establish that a prompt is free of personal information; personal/customer information remains out of scope until the privacy and POPIA review is complete.

Cloudflare's Workers AI data-usage documentation (last updated 16 October 2026) states that for standard inference requests that do not invoke stateful features, Cloudflare does not retain inputs or outputs after they are no longer needed to process the request and deliver the response, subject to limited exceptions. It also states that Workers AI Customer Content is not used to train AI models. Cloudflare may nevertheless retain non-content operational metadata, including account and model identifiers, timestamps, request/response sizes, token or Neuron counts, latency, request source and normalized status/error codes.

Documented content-retention exceptions include customer-enabled storage, AI Gateway logging/caching, application logs, asynchronous/batch features, uploads/adapters and other stateful features. The current gateway uses the native Workers AI binding directly rather than AI Gateway; the Worker does not write prompt/completion content to application logs or storage. Logpush is off, preview URLs are disabled and Worker script observability is off. These are positive configuration controls, not a guarantee against processing required by law or a substitute for checking the applicable customer agreement.

Cloudflare's Workers AI and AI Gateway Service-Specific Terms (last updated 28 September 2026) identify inputs and outputs as Customer Content, state that Cloudflare does not use Customer Content to train generative AI tools unless otherwise agreed, and describe third-party models as third-party products subject to the relevant provider terms. The same terms allow Customer Content use as needed to provide and improve the Services. Read these provisions together with the more specific Workers AI data-usage commitments; do not claim that the service terms provide an unconditional zero-processing or zero-metadata guarantee.

Google's official Gemma 4 model card identifies Gemma 4 26B A4B IT as Apache License 2.0. This Worker invokes the managed model by name and does not package or redistribute model weights. Cloudflare's terms still require customers to comply with applicable third-party model-provider restrictions.

Cloudflare's Data Processing Addendum (DPA) version 6.4 is effective 3 April 2026. The DPA states it applies where Cloudflare processes personal data as processor/sub-processor on behalf of the customer, and becomes effective when the customer signs or otherwise agrees to it. The connected account's actual accepted main agreement and DPA status have not been independently confirmed.

Cloudflare's published sub-processor list is dated 1 October 2025. At that date, it listed CoreWeave (United States) and Nebius BV (England) for Workers AI. That published list is too old to establish the current complete provider chain, and it does not say which provider, region or processing path would handle this model/account's inference. The fact that the Worker runs on Cloudflare's network does not establish model-inference data residency.

**Production gate:** for a South African service, include a POPIA review. Section 72 restricts transfers of personal information outside the Republic unless one of its listed conditions is met. Confirm the actual data flow and each relevant recipient/location; confirm the Cloudflare account's applicable agreement and DPA status; obtain current Workers AI sub-processor and processing-location information; determine the lawful processing and transfer basis, notices and any required authorizations; minimise and redact prompts; and document permitted data categories. Until that review is complete, do not send personal information or sensitive business records through this gateway, and never send payment-card data, authentication secrets or health information.

Official references:
- Workers AI data use: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Workers AI / AI Gateway Service-Specific Terms: https://www.cloudflare.com/service-specific-terms-developer-platform/
- Cloudflare Self-Serve Subscription Agreement: https://www.cloudflare.com/terms/
- Cloudflare DPA: https://www.cloudflare.com/cloudflare-customer-dpa/
- Cloudflare sub-processors: https://www.cloudflare.com/gdpr/subprocessors/cloudflare-services/
- Google Gemma 4 model card: https://github.com/google-gemma/docs/blob/main/docs/models/gemma-4/model-card.md
- Google Gemma 4 Apache 2.0 licence: https://gemma.ai/resources/apache-2/
- South African Protection of Personal Information Act (POPIA), section 72: https://www.justice.gov.za/legislation/acts/2013-004.pdf#page=25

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

- [x] Routing-policy regression head `4fa33ac` passed InnerMe validation #958, including email, South African phone, explicit international phone, numeric identifier, card-like number and sensitive identifier exclusions.
- [x] The strengthened routing guard and request-size/quota wording were deployed to the isolated InnerMe Test Edge Function as version 54; authenticated read-only smoke #319 passed after the Worker cancellation deployment without invoking inference.
- [x] The Worker forwards `request.signal` to `env.AI.run()`; mocked cancellation regression passed in InnerMe validation #972.

### Static and CI validation

- [x] Type-check the Worker and checked-in Supabase Edge Function source.
- [x] Test missing and unauthorized secrets, undersized configured secrets, malformed/oversized requests, role validation, fixed-model enforcement, output bounds and response normalization.
- [x] Test the authenticated Supabase and Node gateway clients without provider calls, including HTTPS, redirect rejection and the shared secret not being forwarded after redirects.
- [x] Confirm restricted route selection, quota guards and Gemini fallback using mocked tests.
- [x] Add Worker-only files to the InnerMe CI path filters and explicitly run the Node gateway-client tests.
- [x] Gateway code/test head `796f27f` passed InnerMe validation #948, including the streamed-body Worker regression.
- [x] Routing-policy head `4fa33ac` passed InnerMe validation #958, including the expanded sensitive-identifier screening tests.
- [x] Latest feature head `cccb8cc` passed InnerMe validation #972, authenticated smoke #319, Paystack #562, site validation #3831, email/push #1436 and Yoco #1306; Yoco completed all three jobs.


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
- [x] Pass the authenticated, read-only, empty-body gateway probe after the cancellation-enabled Worker upload; run #319 confirms the Supabase shared secret authenticates and the Worker rejects before inference.
- [ ] Confirm the Cloudflare account's actual applicable subscription agreement and whether the DPA is accepted/effective.
- [ ] Obtain the current Workers AI sub-processor list and confirm the applicable inference processing locations for Gemma 4 26B A4B IT.
- [ ] Complete the POPIA review, including section 72 cross-border transfer conditions where personal information is transferred outside South Africa, and document the actual data path/recipients.
- [ ] Complete the data-category, privacy-notice, transfer and authorization review before any personal or customer data is submitted.
- [ ] Document and enforce a data-minimisation/redaction policy; do not send sensitive personal, financial, payment-card, authentication-secret or health information during the proof of concept.
- [ ] Confirm the Cloudflare account's Workers Free/Paid plan and available Neuron allowance.
- [ ] Only after the billing check, consider a small, explicitly approved number of non-sensitive staging inferences.
- [ ] Measure response quality against representative InnerMe requests, latency, error rate and Neuron consumption.
- [ ] Verify prompt/completion absence in operational logs and telemetry during the approved inference test.
- [ ] Remove test secrets and the test Worker if the proof of concept is not approved.

### Important staging facts

- Supabase `swayphics-ai` is deployed to the isolated InnerMe Test project as version 54. The active provider quota function includes both `20261214104833_innerme_gateway_gemma_model_alignment.sql` and `20261214115757_innerme_gateway_quota_null_model_guard.sql`.
- Cloudflare confirms Worker version `a8095769-af63-486b-add5-d789e2d254ae` is deployed at 100%, with `AI` and `INNERME_GATEWAY_SECRET` bindings retained, `workers.dev` enabled, preview URLs disabled and Logpush off. It forwards `request.signal` to `env.AI.run()`.
- Cloudflare Logpush, logs, traces, observability and preview URLs are disabled.
- The connected Cloudflare billable-usage API returned HTTP 403 because the credential lacks Billing Read permission. Analytics is telemetry, not a billing meter.
- No Workers AI inference has been run, so no Neuron usage, model quality or live latency result is claimed.
- Production Supabase, production secrets, production database and production traffic routing have not been changed.
- The latest feature head `cccb8cc` contains the request-cancellation propagation change and the smoke-workflow checkout/contract guard.
- PR #442 remains open, draft and unmerged.

## References

- Cloudflare Workers AI bindings: https://developers.cloudflare.com/workers-ai/configuration/bindings/
- Workers AI getting started: https://developers.cloudflare.com/workers-ai/get-started/workers-wrangler/
- Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- AI Gateway logging: https://developers.cloudflare.com/ai-gateway/observability/logging/
