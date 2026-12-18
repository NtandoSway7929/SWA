import { describe, expect, it } from "vitest";
import { exports } from "cloudflare:workers";

const APP_ORIGIN = "https://admin.example.test";

function workerRequest(path, options = {}) {
  const method = options.method || "GET";
  const headers = new Headers();
  if (options.origin) headers.set("Origin", options.origin);
  if (options.clientIp !== null) {
    headers.set("CF-Connecting-IP", options.clientIp || "203.0.113.10");
  }
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  return new Request("https://admin.example.test" + path, {
    method,
    headers,
    body: method === "GET" || method === "HEAD"
      ? undefined
      : options.body === undefined ? undefined : JSON.stringify(options.body)
  });
}

function cookiePair(response) {
  const cookie = response.headers.get("Set-Cookie");
  expect(cookie).toBeTruthy();
  return cookie.split(";")[0];
}

async function loginAndVerify(email) {
  const login = await exports.default.fetch(workerRequest("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    body: { email, password: "synthetic-password-only" }
  }));
  expect(login.status).toBe(202);
  const pendingCookie = cookiePair(login);
  const pending = await exports.default.fetch(workerRequest("/api/admin/session/mfa", {
    cookie: pendingCookie
  }));
  expect(pending.status).toBe(200);
  expect((await pending.json()).mfaRequired).toBe(true);
  const verification = await exports.default.fetch(workerRequest("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    cookie: pendingCookie,
    body: { code: "123456" }
  }));
  expect(verification.status).toBe(200);
  return { login, verification, cookie: cookiePair(verification) };
}


describe("Cloudflare Workers runtime integration", () => {
  it("enforces the per-IP login window through the SQLite-backed Durable Object", async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await exports.default.fetch(workerRequest("/api/admin/session/login", {
        method: "POST",
        origin: APP_ORIGIN,
        clientIp: "203.0.113.250",
        body: {}
      }));
      expect(response.status).toBe(400);
    }

    const limited = await exports.default.fetch(workerRequest("/api/admin/session/login", {
      method: "POST",
      origin: APP_ORIGIN,
      clientIp: "203.0.113.250",
      body: { email: "admin@example.test", password: "synthetic-password-only" }
    }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("runs login, Durable Object session storage, admin verification, BOF read and logout in workerd", async () => {
    const { login, verification, cookie } = await loginAndVerify("runtime-admin@example.test");
    expect(login.status).toBe(202);
    expect(login.headers.get("Set-Cookie")).toMatch(/^__Host-swayphics_admin_mfa=/);
    expect(verification.headers.get("Set-Cookie")).toMatch(/^__Host-swayphics_admin_session=/);
    expect(verification.headers.get("Set-Cookie")).toMatch(/Secure/);
    expect(verification.headers.get("Set-Cookie")).toMatch(/HttpOnly/);
    expect(verification.headers.get("Set-Cookie")).toMatch(/SameSite=Lax/);
    expect(verification.headers.get("Set-Cookie")).not.toMatch(/Domain=/i);

    const cookieValue = cookie;
    const session = await exports.default.fetch(workerRequest("/api/admin/session", {
      cookie: cookieValue
    }));
    expect(session.status).toBe(200);
    const sessionBody = await session.json();
    expect(sessionBody.authenticated).toBe(true);
    expect(sessionBody.user.id).toBe("runtime-admin-user");
    expect(JSON.stringify(sessionBody)).not.toContain("runtime-access-token");

    const assessmentList = await exports.default.fetch(workerRequest("/api/admin/bof/assessments", {
      cookie: cookieValue
    }));
    expect(assessmentList.status).toBe(200);
    const assessmentBody = await assessmentList.json();
    expect(assessmentBody.assessments[0].id).toBe("runtime-assessment-1");

    const assessmentId = "11111111-1111-4111-8111-111111111111";
    const assessmentDetail = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId,
      { cookie: cookieValue }
    ));
    expect(assessmentDetail.status).toBe(200);

    const linkedEnquiry = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/linked-enquiry",
      { cookie: cookieValue }
    ));
    expect(linkedEnquiry.status).toBe(200);
    expect((await linkedEnquiry.json()).enquiry.id).toBe("runtime-enquiry-1");

    const evidenceHistory = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/evidence",
      { cookie: cookieValue }
    ));
    expect(evidenceHistory.status).toBe(200);
    const evidenceBody = await evidenceHistory.json();
    expect(evidenceBody.evidence[0].id).toBe("77777777-7777-4777-8777-777777777777");
    expect(evidenceBody.withdrawals).toEqual([]);
    expect(evidenceBody.retentionEvents).toEqual([]);

    const evidenceCreate = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/evidence",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          sourceType: "website",
          platform: "website",
          sourceStatus: "observed",
          sourceUrl: "https://example.com/",
          sourceTitle: "Example business website",
          observations: { hasContactDetails: true },
          evidenceNotes: "Synthetic public-page observation for runtime test.",
          identityMatchStatus: "ambiguous",
          identityMatchBasis: ["Synthetic test basis"],
          supersedesEvidenceId: null,
          correctionReason: null
        }
      }
    ));
    expect(evidenceCreate.status).toBe(200);
    expect((await evidenceCreate.json()).saved).toBe(true);

    const evidenceWithdrawal = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/evidence-withdrawals",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          requestChannel: "email",
          verificationMethod: "reply_to_assessment_email",
          requestReference: "SYNTHETIC-WITHDRAWAL",
          identityVerified: true
        }
      }
    ));
    expect(evidenceWithdrawal.status).toBe(200);
    expect((await evidenceWithdrawal.json()).recorded).toBe(true);

    const evidenceHold = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/evidence-retention-hold",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          evidenceId: "77777777-7777-4777-8777-777777777777",
          action: "set",
          holdUntil: "2099-01-01T00:00:00.000Z",
          reason: "Synthetic retention hold reason for runtime testing."
        }
      }
    ));
    expect(evidenceHold.status).toBe(200);
    expect((await evidenceHold.json()).eventId).toBe("88888888-8888-4888-8888-888888888888");

    const evidenceHoldRelease = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/evidence-retention-hold",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          evidenceId: "77777777-7777-4777-8777-777777777777",
          action: "release",
          reason: "Synthetic retention hold release reason for testing."
        }
      }
    ));
    expect(evidenceHoldRelease.status).toBe(200);

    const conversionPreview = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/convert",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: { action: "preview" }
      }
    ));
    expect(conversionPreview.status).toBe(200);
    const conversionPreviewBody = await conversionPreview.json();
    expect(conversionPreviewBody.result.status).toBe("possible_matches");
    const matchedLeadId = conversionPreviewBody.result.match_ids[0];

    const conversionLink = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/convert",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: { action: "link_existing", existingLeadId: matchedLeadId }
      }
    ));
    expect(conversionLink.status).toBe(200);
    expect((await conversionLink.json()).result.status).toBe("linked_existing");

    const conversionCreate = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/convert",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          action: "create_new",
          businessNameOverride: "Synthetic New Business",
          confirmCreateNew: true,
          confirmedMatchIds: [matchedLeadId]
        }
      }
    ));
    expect(conversionCreate.status).toBe(200);
    expect((await conversionCreate.json()).result.status).toBe("created");

    const conversionMissingConfirmation = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/convert",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: { action: "create_new", confirmCreateNew: false, confirmedMatchIds: [] }
      }
    ));
    expect(conversionMissingConfirmation.status).toBe(400);

    const privacyRequests = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/privacy-requests",
      { cookie: cookieValue }
    ));
    expect(privacyRequests.status).toBe(200);
    const privacyBody = await privacyRequests.json();
    expect(privacyBody.requests[0].id).toBe("22222222-2222-4222-8222-222222222222");
    expect(privacyBody.events).toHaveLength(1);
    expect(privacyBody.events[0].request_id).toBe(privacyBody.requests[0].id);

    const privacyWithoutSession = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/privacy-requests"
    ));
    expect(privacyWithoutSession.status).toBe(401);

    const privacyRecord = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/privacy-requests",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          requestType: "access",
          requestChannel: "email",
          caseReference: "CASE-TEST-01",
          requestSummary: "Synthetic request summary for runtime testing."
        }
      }
    ));
    expect(privacyRecord.status).toBe(200);
    expect((await privacyRecord.json()).requestId).toBe("44444444-4444-4444-8444-444444444444");

    const privacyVerify = await exports.default.fetch(workerRequest(
      "/api/admin/bof/privacy-requests/22222222-2222-4222-8222-222222222222/verify",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          verificationMethod: "reply_to_assessment_email",
          reason: "Synthetic verification note with enough characters."
        }
      }
    ));
    expect(privacyVerify.status).toBe(200);
    expect((await privacyVerify.json()).eventId).toBe("55555555-5555-4555-8555-555555555555");

    const privacyStatus = await exports.default.fetch(workerRequest(
      "/api/admin/bof/privacy-requests/22222222-2222-4222-8222-222222222222",
      {
        method: "PATCH",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          newStatus: "in_progress",
          reason: "Synthetic status change reason with enough characters."
        }
      }
    ));
    expect(privacyStatus.status).toBe(200);
    expect((await privacyStatus.json()).eventId).toBe("66666666-6666-4666-8666-666666666666");

    const crossOriginPrivacyMutation = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/privacy-requests",
      {
        method: "POST",
        origin: "https://attacker.example",
        cookie: cookieValue,
        body: { requestType: "access", requestChannel: "email" }
      }
    ));
    expect(crossOriginPrivacyMutation.status).toBe(403);

    const extraFieldPrivacyMutation = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/" + assessmentId + "/privacy-requests",
      {
        method: "POST",
        origin: APP_ORIGIN,
        cookie: cookieValue,
        body: {
          requestType: "access",
          requestChannel: "email",
          recordedBy: "attacker-controlled-user-id"
        }
      }
    ));
    expect(extraFieldPrivacyMutation.status).toBe(400);

    const invalidAssessmentId = await exports.default.fetch(workerRequest(
      "/api/admin/bof/assessments/not-a-uuid",
      { cookie: cookieValue }
    ));
    expect(invalidAssessmentId.status).toBe(400);

    const logout = await exports.default.fetch(workerRequest("/api/admin/session/logout", {
      method: "POST",
      origin: APP_ORIGIN,
      cookie: cookieValue
    }));
    expect(logout.status).toBe(204);
    expect(logout.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);
  });

  it("serializes concurrent refreshes through the SQLite-backed Durable Object", async () => {
    const { cookie } = await loginAndVerify("refresh-admin@example.test");

    // Let the intentionally short-lived synthetic access token expire.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const firstPromise = exports.default.fetch(workerRequest("/api/admin/session", {
      cookie
    }));
    await new Promise((resolve) => setTimeout(resolve, 100));

    const concurrent = await exports.default.fetch(workerRequest("/api/admin/session", {
      cookie
    }));
    expect(concurrent.status).toBe(503);
    expect(concurrent.headers.get("Retry-After")).toBe("1");

    const first = await firstPromise;
    expect(first.status).toBe(200);
    const sessionBody = await first.json();
    expect(sessionBody.authenticated).toBe(true);
    expect(sessionBody.user.id).toBe("runtime-admin-user");
    expect(JSON.stringify(sessionBody)).not.toContain("durable-object-rotated-access-token");
  });
});
