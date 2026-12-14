# Business Opportunity Finder Phase 4 — staging browser verification

**Status:** Blocked; no signed-in staging walkthrough has been completed.  
**Checked:** 14 December 2026
**Current integration candidate:** PR [#447](https://github.com/NtandoSway7929/SWA/pull/447), current tested head `cca0ad45206d46e59082e0f356a13aea2e182225` (application code unchanged from `aaeeb81eac2aa96baebbc20c05010b2e467e7576`; later commits are audit-document updates). Current-head site validation [49154019324](https://github.com/NtandoSway7929/SWA/actions/runs/49154019324), evidence database QA [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254), lead-conversion QA [49154019279](https://github.com/NtandoSway7929/SWA/actions/runs/49154019279), and the isolated admin browser/persistence workflow [49154019298](https://github.com/NtandoSway7929/SWA/actions/runs/49154019298) passed. The browser workflow uses a local test environment and does not replace the BOF signed-in staging walkthrough. All 15 workflows associated with the tested PR head completed successfully; the Yoco database job passed on retry after an initial Docker port-bind collision.  
**Candidate branch:** `poc/bof-phase4-mainline-reconciliation`  
**Production boundary:** `main` and the live Swayphics site remain out of scope.

## What was verified during the environment check

- The candidate branch contains the BOF evidence database QA workflow and the BOF open-source bridge workflow. On commit `b767e6f348ac7d4871414c1faada1ebd5f287f11`, the open-source bridge workflow passed both jobs ([run 46844545535](https://github.com/NtandoSway7929/SWA/actions/runs/46844545535)). It includes the synthetic provider/privacy checks, admin regressions, onboarding and bank-transfer upload/preview tests, client-portal and administrator document-upload tests, and Edge Function type checking.
- The isolated database QA workflow passed ([run 46844545581](https://github.com/NtandoSway7929/SWA/actions/runs/46844545581)). It started a disposable local Supabase instance, applied the four Phase 4 evidence migrations plus the actual client-document schema/trigger/Storage SQL section, passed five pgTAP files totalling 122 assertions, and stopped the local stack.
- **BOF isolated browser QA passed on candidate commit `832eeb7a9e0f7767a7450b3ee2e3b9404f550633`** ([run 49271607253](https://github.com/NtandoSway7929/SWA/actions/runs/49271607253)). Playwright/Chromium exercised the actual public assessment and private admin pages on a static preview bound to `127.0.0.1`. The run verified the five-step submission and manual-consent payload, escaped report rendering and internal recommendation URL allowlisting, separate contact consent, preview-origin fail-closed behaviour without a staging backend, authorised admin listing/search/filtering, non-admin denial before reading assessment rows, and desktop/mobile rendering. All Supabase HTTP calls were intercepted and answered with synthetic fixtures; all other external requests were blocked. Screenshots were uploaded as the `bof-isolated-browser-preview` workflow artifact. The test found and prompted the fix for a long report-heading mobile overflow; the final run passed the unchanged 390px viewport-width assertion.
- This browser workflow does **not** contact the production or paused staging Supabase projects and is not a hosted, signed-in staging walkthrough. Database migrations, RLS and concurrency remain covered separately by the existing disposable local Supabase QA workflows.
- The repository's `validate-site.yml` workflow performs validation. Its push branch filters do not include the Phase 4 candidate branch, and it does not publish a candidate-site preview.
- The repository configuration does not identify an active BOF staging URL, a staging bootstrap for this candidate, a non-production administrator identity, or a connected signed-in browser session. A fresh connected Supabase account check on 14 December 2026 found a separate project named `Swayphics Phase 4 Staging`, created on 2 December 2026, but its current status is `INACTIVE` (paused). The project exists and is named for Phase 4 staging, but its schema, Edge Functions, runtime configuration, test identities and suitability for this exact PR head have not yet been revalidated. It cannot currently support the signed-in walkthrough while inactive. The production project `Swayphics Web` and unrelated `Swayphics Payments Test` project were not used.
- The connected-browser integration returned an error because this session has no originating browser context. A signed-in browser walkthrough therefore could not be performed.
- No production or cloud staging service was contacted as a workaround. All passing database tests used the disposable local Supabase stack in GitHub Actions.

The successful disposable-database checks remain evidence of candidate database contracts. The new Playwright run adds rendered public/admin browser coverage with synthetic records and mocked Supabase HTTP; it is more than a source-contract check, but it is still not an authenticated browser session against an active hosted staging backend.

## Required staging boundary

Before the walkthrough, provide or establish all of the following without changing production:

1. **Candidate frontend:** an isolated preview URL serving this exact candidate branch/commit. It must not replace the production custom domain or change the production Pages source. A preview from a different commit is not sufficient.
2. **Separate backend:** a dedicated non-production Supabase project or isolated Supabase development branch. Apply only the candidate BOF migrations and required Edge Function to that environment. Do not point the preview at the production project. The admin assessment page now fails closed on non-canonical origins unless `window.SWAYPHICS_SUPABASE_CONFIG` is set before `business-assessments.js) loads, with a staging project's HTTPS Supabase URL and publishable key. It explicitly rejects the production project on preview origins. Inject this public runtime config through the staging build/bootstrap only; do not commit staging credentials or any service-role/secret key.
3. **Test identity:** a dedicated staging administrator account with the Swayphics admin role, plus a non-admin account for negative access checks. Do not share passwords, service-role keys or access tokens in chat or repository files.
4. **Synthetic data:** fabricated assessment records and test-only public URLs. No production respondent records, customer contact details or real prospect assessments should be copied into staging.
5. **Browser access:** a browser session that can reach the preview and authenticate against the staging backend. Use a dedicated reviewer browser profile, signed out of destination platforms.
6. **Cost approval:** obtain approval before creating any Supabase branch or project that may incur usage charges.

## Signed-in walkthrough

Run these steps only in the isolated staging environment and record pass/fail plus the tested commit.

| Area | Test | Pass condition |
|---|---|---|
| Authentication | Open the assessment workspace signed out | No assessment data or evidence is exposed |
| Role enforcement | Sign in as a non-admin | Assessment records and evidence actions remain inaccessible |
| Admin access | Sign in as the staging admin | Assessment list and permitted details load without console/runtime errors |
| Consent gate | Open synthetic records with current, old and absent manual-review consent | Only the current `bof-public-presence-manual-v2` consent permits manual evidence writes |
| Source handling | Use supplied and missing source URLs | Supplied links open only when selected; missing URLs remain `not_supplied` and are not searched automatically |
| Evidence capture | Record synthetic observations for website, Google Business Profile and social sources | Evidence saves to the separate ledger with the selected status, identity decision and concise factual note |
| Timestamp authority | Attempt to provide a browser timestamp or inspect saved timestamps | Database-generated timestamps are authoritative; browser values cannot backdate or extend expiry |
| Correction lineage | Correct an earlier entry from the same assessment | A new row links to the earlier row, requires a valid reason and leaves the original unchanged |
| Cross-assessment guard | Attempt to reference evidence from another assessment | Database rejects the write |
| Withdrawal | Record a verified synthetic withdrawal | Withdrawal is recorded with the admin and database timestamp; source links and new-review controls are suppressed |
| Post-withdrawal RLS | Attempt another evidence insert after withdrawal | Database rejects the insert, including when attempted outside the UI |
| Historical evidence | Re-open the withdrawn assessment | Existing records remain visible only to authorised admins; the interface does not imply that withdrawal automatically deletes them |
| Provider boundary | Inspect browser/network activity and function behaviour | No assessment data or supplied URL is sent to search, crawl, scrape, browser-automation or AI providers |
| Responsive behaviour | Repeat core admin steps at desktop and mobile widths | Controls remain readable, operable and do not overlap |

Do not use real third-party business profiles as test fixtures. A local or staging-owned static page is sufficient for link-opening behaviour. Do not log into destination platforms, complete CAPTCHA, bypass paywalls or open restricted material.

## Evidence to retain

- Candidate commit SHA and preview URL.
- Staging Supabase project/branch identifier (not keys or tokens).
- Test account roles, without passwords or credentials.
- Pass/fail results for each row above.
- Redacted screenshots of the admin view and withdrawal/correction states.
- Browser console/network findings showing that no provider inspection request was made.
- Relevant staging database test results.

Delete synthetic assessment/evidence fixtures after verification, then stop or remove the temporary staging resources in accordance with the approved cost and retention plan. Do not merge or deploy as part of this test.

## Current decision

**Database and integration QA:** the last fully database-tested code snapshot `cca0ad45206d46e59082e0f356a13aea2e182225` passed evidence/RLS QA [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254) (147 assertions plus lifecycle concurrency) and lead-conversion/rate-limit QA [49154019279](https://github.com/NtandoSway7929/SWA/actions/runs/49154019279) (64 assertions plus duplicate-conversion and 12-session rate-limit concurrency). Site validation [49154019324](https://github.com/NtandoSway7929/SWA/actions/runs/49154019324) and isolated admin browser/persistence run [49154019298](https://github.com/NtandoSway7929/SWA/actions/runs/49154019298) also passed on that snapshot. **Additional current-candidate browser QA:** BOF Isolated Browser QA [49271607253](https://github.com/NtandoSway7929/SWA/actions/runs/49271607253) passed against commit `832eeb7a9e0f7767a7450b3ee2e3b9404f550633`, including the public/admin browser scenarios and 390px mobile checks described above. The later browser/CSS commits do not change database migrations. This improves automated browser confidence, but signed-in hosted staging, owner/privacy and production-change gates remain open.

**Signed-in staging verification: BLOCKED / NOT RUN.**

The remaining blocker is environmental, not a failed CI test: no verified isolated preview URL or staging bootstrap exists for this candidate, and the separate `Swayphics Phase 4 Staging` Supabase project is currently `INACTIVE`. Its configuration and suitability for this candidate have not been revalidated. Dedicated staging admin/non-admin test identities, synthetic assessment records and a connected signed-in reviewer browser are also not yet verified. Do not use the production project or payments test project as substitutes. Before restoring or otherwise activating the staging project, confirm that the action will not incur unapproved charges and that the project can be isolated from production. Once the staging boundary is active and verified, execute this checklist and record the tested commit and actual results in the owner/privacy release gate.
