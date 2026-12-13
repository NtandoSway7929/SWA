# Business Opportunity Finder Phase 4 — manual reviewer operating procedure

**Status:** Candidate operating procedure; owner/privacy approval required before first real review.  
**Applies to:** Provider-free manual public-presence review only.  
**Consent version:** `bof-public-presence-manual-v2`

This procedure governs how an authorised Swayphics administrator reviews public links and records evidence for a BOF assessment. It does not authorise automated search, crawling, scraping, AI summarisation or inspection of private/restricted material.

## 1. Pre-review checks

Before opening any destination:

1. Confirm that the assessment has the current optional manual-review consent version, `bof-public-presence-manual-v2`. Old consent wording for automated provider inspection is not sufficient.
2. Confirm that the assessment is the record being reviewed. Use the BOF assessment reference only to locate the record; it is not proof of identity and is not an access credential.
3. Use only a public URL supplied in the assessment or a public URL the reviewer already knows independently. Do not search for a missing URL. Select `not_supplied` when no link is available.
4. Use the dedicated Swayphics review browser profile. Sign in only to the Swayphics admin workspace in that profile. Ensure that destination platforms and business websites are signed out. This profile limits cookie/session exposure but is not a network sandbox; it does not stop a public-looking hostname from resolving to or redirecting into a private/local network. For uncertain destinations, use a separate review environment with no access to private networks, and stop on any unexpected redirect.
5. Stop if consent is absent/outdated, a withdrawal is recorded, the identity of the business is unclear, or the supplied destination appears unsafe, private or restricted. In the admin viewer, historical evidence may remain visible for authorised audit/request handling when consent is no longer current, but source links are hidden and no new capture is available. A verified withdrawal is shown from its separate ledger even if the consent snapshot later changes.

The reviewer must understand that opening a public link sends an ordinary browser request to the destination and any resources it loads. The destination may receive the reviewer's IP address and browser/device request metadata. Cookies or session identifiers may also be sent if the profile contains them. The application does not route the URL through a search, crawl, scrape or AI provider, but it cannot isolate the reviewer's browser, enforce network boundaries, prevent DNS rebinding or stop a public-looking hostname from redirecting to private/local resources, or suppress destination-side processing.

## 2. Permitted review activity

The reviewer may inspect only information that is publicly visible without authentication or circumvention. Do not:

- sign in to Instagram, Facebook, TikTok, LinkedIn, Google or a business account;
- complete a CAPTCHA, bypass a paywall, access a private group, or open login-only or restricted material;
- submit forms, make purchases, place orders, book appointments, send messages, follow, like, comment, subscribe or otherwise interact with the destination;
- download files or copy full page contents;
- record private messages, customer details, personal contact details not needed for the assessment, customer reviews containing personal information, or information about unrelated individuals;
- paste page text, screenshots, cookies, tokens or browser data into the Swayphics evidence notes or an external tool.

If a destination requires sign-in, CAPTCHA, payment or restricted access, stop. Record `unavailable` or `needs_admin_review` with a short reason that does not disclose unrelated personal information.

## 3. Source classification and URL alignment

Choose the source group that matches the type of public presence being reviewed:

| Source group | Required platform value | Permitted destination pattern |
|---|---|---|
| Business website | `website` | Public business website; not a recognised social-platform or Google Maps/Profile URL |
| Google Business Profile | `google_maps` | Google Maps/Business short link (`maps.app.goo.gl`, `g.page`), Maps subdomain, or Google-domain `/maps` page |
| Social profile | `instagram`, `facebook`, `tiktok` or `linkedin` | A matching platform domain and subdomain |

The form checks these relationships before submission, and the database independently enforces them for direct API writes. A platform value is required even when no URL was supplied. Do not place a Facebook URL in the website group, label an Instagram URL as Facebook, or record an ordinary business site as a Google Business Profile.

Use only a canonical public URL. Do not add query parameters, tracking links, session tokens or URL fragments. The browser and database validators reject IPv4/IPv6 literals and common alternate decimal, hexadecimal and octal IP forms, as well as local/internal hosts; Google Maps/Profile links must match the supported Google hostname/path pattern, and the reviewer must confirm the loaded destination after navigation. These are boundary filters, not a guarantee against DNS rebinding or unsafe content at a public hostname. If a short link redirects to an unexpected destination or a destination that does not match the selected source group, stop rather than trying to work around the control.

## 4. Record observable facts, not conclusions

For each source, record the minimum facts needed to describe the public presence:

- **Review status:** `observed`, `needs_admin_review`, `unavailable` or `not_supplied`.
- **Page/profile title:** only the visible title, if useful.
- **Visible signals:** whether the business name, location, services/products, pricing, contact route, or booking/ordering route is visibly present.
- **Short note:** a concise factual description in your own words. Do not paste source content.
- **Identity status:** `confirmed`, `ambiguous`, `rejected` or `not_checked`.
- **Identity basis:** the public signals that support the identity decision, stated without guessing.

Keep the source's availability separate from the identity decision. A page can be visible while business identity remains ambiguous. `confirmed` should be used only where the visible signals adequately connect that page to the assessed business. If the name, location or other signals conflict or are inconclusive, choose `ambiguous` or `not_checked`. Use `rejected` only when there is affirmative evidence that the page belongs to a different business.

Do not infer revenue, customer volume, audience reach, ownership, budget, purchasing power or willingness to pay from a public profile unless direct evidence specifically supports the claim. Those are separate commercial qualification questions, not facts created by an evidence note.

`not_supplied` does not mean a business has no website or profile. `unavailable` does not mean the source does not exist. Neither status is a negative finding about the business.

## 5. Corrections

Do not edit or overwrite a saved evidence row. Create a new correction entry, select the earlier record it supersedes, and explain the specific error and correction in 20–500 characters. Keep the correction factual, avoid adding new personal information, and ensure the earlier record belongs to the same assessment. The database enforces the relationship and preserves the original row as audit history until its scheduled expiry.

## 6. Consent withdrawal

When a respondent or authorised representative requests withdrawal:

1. Stop any review in progress. Do not open further source links or add evidence.
2. Verify the requester's identity or authority using an appropriate existing contact route, such as a reply from the assessment email, callback to the supplied assessment number, or another verified client channel.
3. Do not request or store identity-document copies, full original messages, passwords or unnecessary personal details.
4. Record only the request channel, verification method and (optionally) a minimal internal case reference in the admin withdrawal form. Confirm the identity-verification checkbox only after actual verification.
5. Confirm that the admin workspace records the withdrawal and suppresses source links and future evidence controls.

The database records withdrawals append-only and blocks subsequent manual evidence inserts for that assessment. Withdrawal does not automatically erase historic evidence or the assessment. Historical data remains subject to its retention schedule and to any separately assessed access, correction, objection or deletion request. Escalate such requests to the designated privacy contact rather than promising automatic deletion.

## 7. Evidence retention and escalation

Manual evidence rows have a candidate 90-day retention period measured from the database-generated capture timestamp. The scheduled purge applies only to the manual evidence ledger; it does not delete the assessment, contact request or CRM record. Provider-managed backups, logs and exports have separate retention lifecycles.

Do not place a retention hold to preserve useful sales information. Any proposed hold must be escalated to an authorised owner/privacy reviewer, supported by a specific lawful reason and an end date, and entered only by a privileged database operator.

Escalate before proceeding when:
- consent is missing, stale, ambiguous or disputed;
- the requester's identity or authority cannot be verified;
- the public link appears to expose private information or redirects unexpectedly;
- the evidence suggests a materially different business or identity concern;
- a data subject requests access, correction, objection, deletion or restriction;
- a security incident, unexpected provider request or accidental disclosure occurs.

For privacy requests, use the contact route published in the Privacy Policy: `info@swayphics.co.za`. Do not promise a legal outcome or a deadline that has not been approved by the owner/privacy reviewer.

## 8. Per-record close-out checklist

Before saving each entry, confirm:

- [ ] The current manual consent is present and no withdrawal exists.
- [ ] The source was supplied or independently known; no automatic search was used.
- [ ] The dedicated reviewer profile was signed out of the destination platform, and any uncertain destination was reviewed only from an environment isolated from private networks.
- [ ] The source group, platform and public URL correspond.
- [ ] Only public, directly observed facts are recorded.
- [ ] Identity confidence is explicit and supported by the stated basis.
- [ ] No unnecessary personal information or copied page content is included.
- [ ] A correction includes a valid reason and points to a row from the same assessment.
- [ ] The database save succeeded and the reviewer did not attempt to edit/delete an existing row.

## Approval status

Business owner approval: **Pending**  
Privacy/legal review: **Pending**  
Reviewer training and role assignment: **Pending**  
Staging walkthrough: **Pending**

This procedure is not evidence of POPIA compliance or legal approval. Do not begin real respondent reviews until the owner/privacy release gate and signed-in staging walkthrough are complete.
