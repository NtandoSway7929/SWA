# InnerMe ecosystem integration — Phase 2

**Status:** Frontend integration implementation in review.  
**Depends on:** Phase 1 PR #495 and its gateway context contract.  
**Scope:** Shared public assistant launcher on Swayphics Insights and the Swayphics booking site.

## Implemented

- A single shared, static JavaScript/CSS widget is hosted in the SWA repository and loaded by absolute HTTPS URL from both subdomains.
- Insights pages identify themselves as the `insights` surface. Article pages pass only the article slug as a resource identifier; the page body is not sent.
- Booking pages identify themselves as the `booking` surface and use the `booking_assistance` task.
- The browser sends only the current message, up to eight in-page transcript entries, and the allowlisted context envelope.
- The existing technical abuse-control session key is reused. Raw session identifiers are sent only in the existing `x-innerme-session` header; the gateway hashes them before rate-limit storage.
- Conversation history remains in JavaScript memory for the current page only. It is not persisted to localStorage or sessionStorage.
- User content is inserted with `textContent`, and messages are bounded to 1,400 characters.
- Booking context is origin-bound to `https://booking.swayphics.co.za`.

## Important capability boundary

Phase 2 is context-aware chat, not yet article summarisation, article Q&A, document ingestion, or live funding matching. The widget does not scrape or submit article text, funding application documents, booking form values, customer information, or private workspace records.

The context envelope is navigation metadata, not evidence. An article slug or FBO resource ID does not give the model the content of that source. The user-facing assistant must not claim to have read or verified a source it has not been given.

Live slot availability is checked by the booking form, not by this chat widget. InnerMe must not claim to have made or changed a booking.

## Booking facts supplied to InnerMe

- The consultation types are Introductory Consultation, Brand & Design Consultation, Website & Digital Consultation, and General Project Consultation.
- All consultation appointment types are currently free.
- The available discussion channels are Google Meet, WhatsApp and phone call.
- The booking site lists weekday availability from 09:00 to 17:00 South African time and requires at least 24 hours' notice.
- Actual availability is confirmed by the booking form's live availability request.

## Verification

The widget contract tests verify message/context bounds, no transcript persistence, no booking form/customer payload, safe text rendering and accessible contrast/focus styling. Gateway Deno tests and Swayphics site validation are included in the SWA PR checks.

## Deployment boundary

The SWA backend/origin changes depend on Phase 1 and must be deployed before the Insights and Booking frontends can successfully call the endpoint from their new origins. No production deployment or inference is performed by this PR.
