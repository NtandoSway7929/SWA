# Admin BFF commercial read-permission audit

**Reviewed:** 18 December 2026  
**Target:** Production Supabase project `sqifhribgsqfaxgtobsa` (Swayphics Web).  
**Method:** Read-only PostgreSQL catalog, column, grant, RLS-policy and constraint queries, plus source review of the proposal-delivery and sales-handoff dashboard modules.  
**Change boundary:** No database, function, authentication, secret, Cloudflare, DNS or production setting was changed.

## 1. Executive decision

Three read-only routes are now implemented in the isolated shared admin BFF prototype:

- `GET /api/admin/proposals/review-board`
- `GET /api/admin/sales-handoff`
- `GET /api/admin/quotes/:quote_id/items`

They use the current administrator's server-held Supabase user JWT and fixed PostgREST projections. The production tables have RLS policies requiring `is_swayphics_admin()`. The BFF does not use a service-role key and does not call any commercial write RPC in this slice.

The production review found the following access model:

| Table | RLS | Authenticated SELECT | Authenticated INSERT/UPDATE | Production row count at audit |
|---|---:|---:|---:|---:|
| quotes | Enabled | Yes | Yes, subject to active-admin RLS | 0 |
| quote_review_responses | Enabled | Yes | No | 0 |
| quote_review_links | Enabled | Yes | No | 0 |
| quote_items | Enabled | Yes | No | 0 |
| swayphics_project_agreements | Enabled | Yes | No | 0 |
| client_projects | Enabled | Yes | Yes, subject to active-admin RLS | 0 |

Each table's inspected authenticated policy uses `is_swayphics_admin()`. The read-only prototype retains the user's session token so those policy predicates remain an independent database boundary.

## 2. Proposal review board

Source: `admin-dashboard/proposal-delivery.js`.

The existing dashboard reads:

- `quotes`: `id,status,quote_number,proposal_id,proposal_version_id,valid_until`, ordered by `created_at DESC`.
- `quote_review_responses`: `quote_id,decision,respondent_name,respondent_email,message,submitted_at`, ordered by `submitted_at DESC`.
- `quote_review_links`: `id,quote_id,expires_at,revoked_at,responded_at`, ordered by `created_at DESC`.

The BFF uses those same fixed column sets. It applies quote limit 101 (maximum returned 100), response/link limit 201 (maximum returned 200), validates quote relationships and bounds free-text fields. It rejects caller-supplied query parameters and has a 1 MiB serialized response ceiling.

**Important secret exclusion:** `quote_review_links.token_hash` is present in the production schema and has a unique constraint. The proposal dashboard does not need the raw token hash. The BFF does not select, map or return it. It also does not return link recipient fields or the raw review token.

The board includes the most recent response and most recent review-link state per quote, matching the dashboard's map-by-quote behaviour.

## 3. Accepted-sale handoff

Source: `admin-dashboard/proposal-sales-handoff.js`.

The existing dashboard reads:

- `quotes`: `id,title,amount,status,quote_number,lead_id,client_id,invoice_id,proposal_id`, ordered by `created_at DESC`.
- `swayphics_project_agreements`: accepted agreement identifiers, quote/proposal/version/lead/client linkage, agreement title, proposal and commercial snapshots, Terms URL/hash/acceptance statement, accepted-by name/email and acceptance timestamp.
- `client_projects`: `id,client_id,name,status,due_date,value,payment_status,source_quote_id,source_agreement_id`, restricted to non-null source quote.

All three collections have a 101-row sentinel (maximum 100 returned). The BFF validates UUIDs, quote/agreement/project references and the accepted-sale association; it enforces a 2 MiB serialized response ceiling.

The accepted agreement snapshots are retained because the current UI explicitly displays the proposal and commercial JSON snapshots and the terms acknowledgement. They are rendered as text in the current dashboard. The BFF returns only the named snapshot fields, and it normalizes the Terms URL to the canonical Swayphics Terms & Conditions path unless the stored URL is already the exact HTTPS Swayphics origin/path. No storage path, signing secret or write capability is exposed.

## 4. Quote line items

The sales-handoff UI loads quote items only after a specific accepted quote is selected. The BFF binds the quote UUID to the route and uses this fixed projection:

`service_name_snapshot,description,quantity,billing_interval,position`

The read is filtered by the path-bound `quote_id`, ordered by `position ASC`, limited to 101 (maximum 100 returned), validates positions/quantity/text bounds and has a 512 KiB response ceiling. It does not return `unit_price`, `line_total` or caller-selected columns.

## 5. Commercial write operations remain separate

The following operations are not exposed by this read-only slice:

- `admin_issue_swayphics_quote_review`;
- `admin_revoke_swayphics_quote_review`;
- `admin_convert_accepted_quote_to_client`;
- `admin_create_project_from_accepted_quote`.

The production definitions inspected for those four SECURITY DEFINER RPCs each check `auth.uid()` and `is_swayphics_admin()`. They lock the relevant quote/link/lead/agreement/project rows and enforce distinct business preconditions.

In particular:

- Issuing a review link accepts only an unissued draft quote, requires the current approved proposal version, verifies linked lead/client email and recorded marketing consent where required, revokes superseded unresponded links, changes quote state and creates a new random token/hash.
- Revoking a link locks the row, refuses a link with a recorded response, records revocation and may return an un-invoiced sent quote to draft.
- Converting an accepted quote requires a recorded accepted response and Terms acknowledgement, locks quote and lead, performs the lead-to-client association and associates the agreement under a same-transaction authorization.
- Project creation requires an accepted quote already linked to a client, a matching accepted agreement/Terms acknowledgement and quote line items; it validates assignee, locks existing source project and invoice, and links invoice/project inside the RPC transaction.

These write operations need their own named BFF handlers, field allowlists, error mapping, audit and retry semantics. They are deliberately not bundled into the read routes.

## 6. Validation and release state

The current prototype tests use synthetic data only. They verify the fixed read projections, user-token forwarding, token-hash exclusion, query-parameter rejection, quote/agreement/project linkage, canonical Terms URL fallback, quote-item path scoping and exclusion of unselected financial fields.

The production audit returned zero rows in these six tables at audit time. That does not prove future data volume will remain small; the fixed row limits and response-byte ceilings remain mandatory.

The new routes are not wired into `proposal-delivery.js` or `proposal-sales-handoff.js`; those browser modules still use the existing localStorage bearer-token model. The BFF remains an isolated prototype and is not deployed.

No production schema, RPC, Edge Function, RLS policy, key, secret, Worker, DNS or authentication setting was changed.
