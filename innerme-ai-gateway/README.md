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
- A content-only staging Worker update was deployed at 12:03:12 UTC as version `344596fc-1a89-4718-bca7-45dfd40517fd` (100% of staging traffic). It adds a streamed 8 KiB body cap: the Worker counts bytes as it reads, cancels an oversized body before JSON parsing, and does not rely on `Content-Length` as the authoritative limit.
- Post-upload Cloudflare settings inspection confirmed that the `AI` and `INNERME_GATEWAY_SECRET` bindings remain present, `workers.dev` remains enabled, preview URLs remain disabled and Logpush remains off. No model inference was run.
- Supabase Edge Function `swayphics-ai` is deployed to the isolated InnerMe Test project as version 53. Version 53 includes strengthened conservative copywriting-route screening for explicit international phone formats, 13-digit numeric identifiers, payment-card-like sequences and selected sensitive identifier terms. This is not complete PII/DLP detection; personal information remains out of scope.
- The bounded Gemini copywriting fallback remains in place. The broader workspace fallback still uses its separate existing direct Cloudflare path.
- Supabase's application guard allows at most 100 Cloudflare requests per UTC day and 8,000 request bytes per request. This is not a Cloudflare Neuron allowance or a dollar-cost cap.
- The Gemini guard remains capped at 40 requests per UTC day and 24,000 request bytes per request.
- The account's Workers Free/Paid billing plan and remaining Neuron allowance have not been verified. No live inference has been run; model quality, latency and actual Neuron use are therefore unmeasured.
- The account billable-usage API returned HTTP 403 because the connected credential lacks Billing Read permission. Cloudflare analytics is telemetry, not a billing meter.
- Gateway code/test head `796f27f` passed InnerMe validation #948, including the streamed-body Worker regression, both gateway-client suites and the live unauthenticated Worker rejection check. Authenticated test-admin smoke #293, Paystack #537, site validation #3798, email/push #1408 and all three Yoco #1281 jobs also passed on that head.
- On code head `865e5c8`, InnerMe validation #950, authenticated runtime smoke #295, site validation #3801 and email/push #1411 passed. Smoke #295 ran after the Worker upload and confirmed that the Supabase shared secret authenticated against the deployed Worker, the empty request was rejected before inference, and no Neurons were consumed. The later validation set on code/documentation head `ce6267c` also passed: InnerMe #953, Paystack #543, site #3806 and email/push #1414. Authenticated smoke #296 passed on the earlier head `521d54e`. Yoco #1281 and #1284 passed all three disposable QA jobs; the newer Yoco #1287 run has passed Deno and PostgreSQL grammar checks and is still running its disposable database job.
- The deployed Worker module was retrieved from Cloudflare and compared with the checked-in `innerme-ai-gateway/src/index.js`; the module contents match exactly.
- The authenticated runtime smoke workflow now includes `innerme-ai-gateway/**` in its pull-request and main-branch push path filters, so future Worker changes trigger the isolated authenticated smoke.
- The latest PR head `eef4e6d` contains documentation-only updates after the validated code head `ce6267c`; no application or Worker code changed in those final documentation commits. PR #442 remains open, draft and unmerged. Production Supabase and production traffic remain unchanged.

## Data use, privacy and model licence

The Supabase copywriting-route eligibility check is a conservative pattern heuristic, not a full PII/DLP classifier. It rejects detected email addresses, South African phone-like formats, explicit `+`/`00` international phone formats, 13-digit identifier patterns, 13–19 digit payment-card-like sequences and selected sensitive-identifier/business terms. It cannot reliably detect personal names, arbitrary free-form identifiers, every address or every national phone format. Passing this check does not establish that a prompt is free of personal information; personal/customer information remains out of scope until the privacy and POPIA review is complete.

Cloudflare's Workers AI data-usage documentation, last updated 16 October 2026, states that for standard inference requests that do not invoke stateful features, it does not retain inputs or outputs after they are no longer needed to process the request and return the response. It also states that Workers AI Customer Content is not used to train AI models. This is not a blanket statement that no metadata is retained: Cloudflare may retain account/model identifiers, timestamps, request/response sizes, token or Neuron counts, latency, request source and normalized status/error codes.

The documented exceptions matter. Content may be stored where a customer enables stateful storage, AI Gateway logging/caching, application logs, asynchronous/batch workflows, or other content-retaining features. This staging route calls the native Workers AI binding directly; it does not route through AI Gateway, use an AI Gateway cache, or write prompt/completion content to Worker logs, storage or application telemetry. Worker Logpush is off, preview URLs are disabled, and script observability is off. These configuration checks reduce the identified storage paths but do not replace account-contract review or guarantee that no legally required processing can occur.

Cloudflare's Service-Specific Terms for Workers AI and AI Gateway were last updated 28 September 2026. They treat inputs and outputs as Customer Content, say Cloudflare does not use Customer Content to train generative AI tools unless otherwise agreed, and state that the models offered are third-party products subject to applicable model-provider terms. The same terms also describe use of Customer Content as needed to provide and improve the Services. This should be read alongside the more specific Workers AI data-usage commitments; it is not appropriate to turn the documentation into a broader legal guarantee than it makes.

Cloudflare's published Gemma 4 model card identifies the Gemma 4 26B A4B instruction model as Apache License 2.0. The Worker calls the managed model by identifier and does not bundle or redistribute model weights. Cloudflare's terms nevertheless make the customer responsible for observing applicable third-party model terms and use restrictions.

Cloudflare's Data Processing Addendum version 6.4 is effective 3 April 2026 and says it applies where Cloudflare processes personal data as processor/sub-processor on behalf of a customer, subject to applicable data-protection laws. It also says it becomes effective when the customer signs or otherwise agrees to it. The account's accepted agreement and DPA status have not been independently confirmed.

Cloudflare's published sub-processor list is dated 1 October 2025. At that date it listed CoreWeave (United States) and Nebius BV (England) for Workers AI. The list is too old to establish today's complete provider chain, and it does not show which listed provider, location or processing path would serve this particular model request. Do not infer regional data residency from the Worker being deployed in Cloudflare's network.

**Production privacy gate:** confirm the account's applicable main agreement and accepted DPA; obtain the current Workers AI sub-processor/processing-location information from Cloudflare; determine whether any submitted business or personal information is permitted for this processing; minimise and redact prompts; and document the end-user privacy notice/consent basis where required. Until that review is complete, do not send sensitive personal, financial, payment-card, authentication-secret or health information through the gateway.

Official references:

- Cloudflare Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Cloudflare Service-Specific Terms: https://www.cloudflare.com/service-specific-terms-developer-platform/
- Cloudflare Self-Serve Subscription Agreement: https://www.cloudflare.com/terms/
- Cloudflare Data Processing Addendum: https://www.cloudflare.com/cloudflare-customer-dpa/
- Cloudflare sub-processors: https://www.cloudflare.com/gdpr/subprocessors/cloudflare-services/
- Google Gemma 4 model card: https://github.com/google-gemma/docs/blob/main/docs/models/gemma-4/model-card.md
- Google Gemma 4 Apache 2.0 licence: https://gemma.ai/resources/apache-2/
- South African Protection of Personal Information Act (POPIA), section 72: https://www.justice.gov.za/legislation/acts/2013-004.pdf#page=25

## Local tests

Run `npm test` from this directory for the isolated Worker and Node-client tests. The Supabase gateway adapter is tested with:

```sh
deno test --no-lock supabase/functions/swayphics-ai/innerme-gateway-client.test.ts
```

The tests mock the AI binding or fetch. They do not make billable inference requests. InnerMe validation #959 passed on head `edf49a9`, including the new sensitive-identifier route tests, Supabase gateway client, Worker and Node client suites, and remaining regression tests. Authenticated read-only smoke #304 passed after staging function version 53 was deployed; it did not invoke model inference.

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

Only `system`, `user`, and `assistant` roles are accepted. Model selection is fixed in the Worker. The Worker enforces the 8 KiB request-body ceiling during streaming and cancels oversized bodies before parsing, with `Content-Length` used only for early rejection. Requests are also capped at 12 messages, 4,000 characters per message and 12,000 total message characters. Output is capped at 700 tokens. The Worker returns normalized response content and optional provider usage metadata.
