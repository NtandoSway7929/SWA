# BOF submission security candidate v13

Status: isolated source candidate only. This directory is not the deployed Supabase function entrypoint and must not be deployed directly.

The production v12 source snapshot remains at the parent function root. Candidate v13 is separate so the historical deployed implementation is not silently overwritten.

Candidate changes: trusted `cf-connecting-ip` only; no caller-controlled forwarding-header fallback; fail-closed rate limiting; rate limit before idempotency replay; bounded streaming body reads; exact `application/json` media type; pinned Supabase JS SDK `2.120.1`.

**Unresolved release blocker:** the helper assumes Supabase's managed ingress overwrites `cf-connecting-ip`. Supabase has not published a formal guarantee for this exact trust boundary. Verify spoofed-header behaviour with synthetic requests in an isolated Supabase project before promoting the candidate. Unit tests do not establish header provenance.

No real respondent data, external search provider, crawler, production secret, setting or resource is used by this candidate.
