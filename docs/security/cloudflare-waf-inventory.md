# Cloudflare WAF and bot-protection inventory

**Reviewed:** 17 December 2026  
**Zone:** `swayphics.co.za` (Free Website plan)  
**Scope:** Read-only Cloudflare Rulesets, Bot Management and zone-setting inspection, plus a 24-hour read of the legacy rate-limit analytics endpoint.

## Current verified controls

| Control | Live value | Interpretation |
|---|---|---|
| Bot Fight Mode | On | Challenges traffic matching known bot patterns across the proxied zone. |
| JavaScript detections | On | Required by the Cloudflare API before Bot Fight Mode could be enabled on this zone. |
| Security Level | Medium | Existing general security-level setting. |
| Browser Integrity Check | On | Existing browser-header integrity control. |
| Always Use HTTPS | On | HTTP requests to proxied hostnames are redirected to HTTPS. |
| Minimum TLS version | TLS 1.2 | Lower TLS versions are not accepted at the Cloudflare edge. |
| L7 DDoS protection | Cloudflare managed ruleset listed | Cloudflare states HTTP DDoS mitigation is always on for all plans. |

Bot Fight Mode was enabled on 17 December 2026 after the first API update was rejected because JavaScript detections were disabled. The successful update set both `fight_mode=true` and `enable_js=true`. A subsequent read-back confirmed both values remained true.

## Ruleset inventory

The zone's Rulesets API returned:

- Cloudflare Normalization Ruleset, managed, `http_request_sanitize`, version 6.
- Cloudflare Managed Response Firewall Default, managed, `http_response_firewall_custom`, version 2.
- Cloudflare Managed Free Ruleset, managed, `http_request_firewall_managed`, version 94.
- DDoS L7 ruleset, managed, `ddos_l7`, version 3592.
- Swayphics response security headers, zone-owned, `http_response_headers_transform`, version 2.

The managed Free Ruleset detail response contains enabled block rules for known exploit patterns and vulnerabilities. The L7 DDoS ruleset contains managed block and dynamic-mitigation actions. These are managed Cloudflare resources, not Swayphics-authored custom expressions.

The zone has no configured entrypoint ruleset returned for:

- `http_request_firewall_custom`
- `http_ratelimit`

The API also returned 404 when asked for the zone-level `http_request_firewall_managed` phase entrypoint, even though the managed Free Ruleset resource appears in the zone ruleset list. This API view is therefore insufficient to assert exactly how the Free Ruleset is attached or enforced. The dashboard's Security Rules / Managed Rules view should be checked before representing the managed ruleset as active on the zone.

There are no Swayphics-authored WAF custom rules or rate-limiting rules in the inspected zone Rulesets list.

## Rate-limit analytics

The Cloudflare zone rate-limit analytics endpoint was queried for 16 December 2026 20:00 UTC through 17 December 2026 20:00 UTC with one-hour buckets. It returned an empty labels object and empty rules for all 24 buckets.

This aligns with the missing `http_ratelimit` entrypoint, but the endpoint is deprecated. It reports rate-limiting rule actions only; it does not report Bot Fight Mode challenges or general WAF actions. The empty response is not evidence that Bot Fight Mode had no effect.

## Security Events visibility and false-positive review

Cloudflare's current documentation states that the Free plan exposes Security Events sampled logs only, with up to 31 days of retention and a maximum 30-day query window. The dashboard path is **Security / Analytics / Events**. Each sampled event includes the action and the service that took it. Bot Fight Mode events are labelled **Bot Fight Mode** in the Service field.

The connected Cloudflare API schema does not expose an equivalent zone-level Security Events sampled-log query in the inspected endpoint set. This audit therefore could not retrieve individual Bot Fight Mode or WAF event rows through the API. An operator still needs to inspect the dashboard sampled logs after Bot Fight Mode was enabled, paying particular attention to:
- payment-provider callbacks and return flows;
- booking submissions and management links;
- client-portal document access and uploads;
- uptime monitors, indexing crawlers and legitimate automated integrations;
- the Swayphics admin login and Insights interactions.

Cloudflare states that Bot Fight Mode can produce false positives, is evaluated separately from Ruleset Engine rules, and cannot be skipped or bypassed with custom WAF rules. On the Free plan, a false positive requires disabling the feature or upgrading to a plan with Super Bot Fight Mode for granular exceptions.

## Important boundary: direct Supabase traffic

The browser code calls Supabase Auth, PostgREST and Edge Function endpoints on the Supabase project hostname. Those requests do not pass through the `swayphics.co.za` Cloudflare zone. Cloudflare WAF and Bot Fight Mode on this zone therefore protect the proxied Swayphics web hostnames, not the direct Supabase API endpoints. Supabase-side authentication, Edge Function validation, RPC limits and database authorization remain necessary.

## Recommended next steps

1. Inspect Security Events sampled logs in the Cloudflare dashboard and record any Bot Fight Mode challenges/false positives for the critical workflows listed above.
2. Confirm in the dashboard whether the Cloudflare Managed Free Ruleset is enabled and review its effective rule configuration. The API phase-entrypoint mismatch means the current read-only API inventory is not sufficient to close that question.
3. Do not add a generic WAF rule or rate limit to the static Swayphics web zone as a substitute for Supabase API protection. Direct Supabase traffic needs controls at Supabase Auth, Edge Functions and database layers.
4. Only add custom WAF or rate-limit rules after Security Events or observed traffic identifies a concrete, proxied route and a threshold that can be validated without disrupting legitimate checkout, booking, portal or admin activity.

## Change-control boundary

No custom WAF rule, rate-limiting rule, security-level setting, Browser Integrity setting, TLS setting, or DNS record was changed during this inventory. Bot Fight Mode and JavaScript detections remain enabled as verified above. The managed Free Ruleset's effective attachment state remains to be verified in the dashboard.
