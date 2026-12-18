import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

function makeRuntimeJwt(aal) {
  const payload = btoa(JSON.stringify({
    sub: "runtime-admin-user",
    aal,
    exp: 4102444800
  })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return "header." + payload + ".runtime-signature";
}

function supabaseMock(request) {
  return (async () => {
    const url = new URL(request.url);
    const auth = request.headers.get("Authorization");
    const apiKey = request.headers.get("apikey");
    const bearerPresent = typeof auth === "string" && auth.startsWith("Bearer ");
    const json = (value, status = 200) => new Response(JSON.stringify(value), {
      status,
      headers: { "Content-Type": "application/json" }
    });

    if (url.pathname === "/auth/v1/token" &&
        url.searchParams.get("grant_type") === "password" &&
        request.method === "POST") {
      const body = await request.json();
      return json({
        access_token: makeRuntimeJwt("aal1"),
        refresh_token: "runtime-refresh-token",
        expires_in: body.email === "refresh-admin@example.test" ? 1 : 3600,
        user: { id: "runtime-admin-user", email: body.email }
      });
    }

    if (url.pathname === "/auth/v1/token" &&
        url.searchParams.get("grant_type") === "refresh_token" &&
        request.method === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 750));
      return json({
        access_token: makeRuntimeJwt("aal2"),
        refresh_token: "durable-object-rotated-refresh-token",
        expires_in: 3600
      });
    }

    if (url.pathname === "/auth/v1/user" && request.method === "GET") {
      if (!bearerPresent) return json({ error: "missing bearer" }, 401);
      return json({
        id: "runtime-admin-user",
        email: "runtime-admin@example.test"
      });
    }

    if (url.pathname === "/rest/v1/auth/factors" && request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([]);
    }

    if (url.pathname === "/auth/v1/factors" && request.method === "POST") {
      if (!bearerPresent) return json({ error: "missing bearer" }, 401);
      return json({
        id: "runtime-totp-factor",
        factor_type: "totp",
        status: "unverified",
        friendly_name: "Runtime authenticator",
        totp: {
          qr_code: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
          secret: "RUNTIME-TOTP-SECRET"
        }
      });
    }

    if (url.pathname === "/auth/v1/factors/runtime-totp-factor/challenge" &&
        request.method === "POST") {
      if (!bearerPresent) return json({ error: "missing bearer" }, 401);
      return json({ id: "runtime-totp-challenge" });
    }

    if (url.pathname === "/auth/v1/factors/runtime-totp-factor/verify" &&
        request.method === "POST") {
      if (!bearerPresent) return json({ error: "missing bearer" }, 401);
      const body = await request.json();
      if (body.challenge_id !== "runtime-totp-challenge" || body.code !== "123456") {
        return json({ error: "invalid TOTP" }, 400);
      }
      return json({
        access_token: makeRuntimeJwt("aal2"),
        refresh_token: "runtime-refresh-token-mfa",
        // Force the active token into the refresh window for the concurrency test.
        expires_in: 1,
        user: { id: "runtime-admin-user", email: "runtime-admin@example.test" }
      });
    }

    if (url.pathname === "/rest/v1/rpc/is_swayphics_admin" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json(true);
    }


    if (url.pathname === "/rest/v1/website_enquiries" && request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([{
        id: "runtime-enquiry-1",
        assessment_id: "11111111-1111-4111-8111-111111111111",
        name: "Synthetic Contact"
      }]);
    }




    if (url.pathname === "/rest/v1/rpc/convert_business_assessment_to_lead" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      const body = await request.json();
      if (body.p_action === "preview") {
        return json({
          status: "possible_matches",
          assessment_id: body.p_assessment_id,
          business_name_required: false,
          matches: [{ id: "99999999-9999-4999-8999-999999999999", business_name: "Synthetic Existing Lead" }],
          match_ids: ["99999999-9999-4999-8999-999999999999"]
        });
      }
      if (body.p_action === "link_existing") {
        return json({ status: "linked_existing", lead_id: body.p_existing_lead_id });
      }
      if (body.p_action === "create_new") {
        return json({ status: "created", lead_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", lead_status: "new" });
      }
    }

    if (url.pathname === "/rest/v1/rpc/record_business_assessment_privacy_request" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      return json("44444444-4444-4444-8444-444444444444");
    }

    if (url.pathname === "/rest/v1/rpc/verify_business_assessment_privacy_request" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      return json("55555555-5555-4555-8555-555555555555");
    }

    if (url.pathname === "/rest/v1/rpc/update_business_assessment_privacy_request_status" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      return json("66666666-6666-4666-8666-666666666666");
    }

    if (url.pathname === "/rest/v1/business_assessment_privacy_requests" &&
        request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([{
        id: "22222222-2222-4222-8222-222222222222",
        assessment_id: "11111111-1111-4111-8111-111111111111",
        request_type: "access",
        status: "verification_pending",
        identity_verified: false,
        received_at: "2026-12-14T10:00:00Z"
      }]);
    }

    if (url.pathname === "/rest/v1/business_assessment_privacy_request_events" &&
        request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([{
        id: "33333333-3333-4333-8333-333333333333",
        request_id: "22222222-2222-4222-8222-222222222222",
        assessment_id: "11111111-1111-4111-8111-111111111111",
        event_type: "request_recorded",
        reason: "Request recorded; identity and authority verification is pending."
      }]);
    }


    if (url.pathname === "/rest/v1/business_assessment_manual_evidence" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      return new Response(null, { status: 201 });
    }

    if (url.pathname === "/rest/v1/business_assessment_manual_evidence_withdrawals" &&
        request.method === "POST") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      return new Response(null, { status: 201 });
    }

    if (url.pathname === "/rest/v1/rpc/set_business_assessment_manual_evidence_retention_hold" ||
        url.pathname === "/rest/v1/rpc/release_business_assessment_manual_evidence_retention_hold") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") return json({ error: "missing authorization" }, 401);
      return json("88888888-8888-4888-8888-888888888888");
    }

    if (url.pathname === "/rest/v1/business_assessment_manual_evidence" &&
        request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([{ id: "77777777-7777-4777-8777-777777777777", assessment_id: "11111111-1111-4111-8111-111111111111", source_type: "website" }]);
    }

    if (url.pathname === "/rest/v1/business_assessment_manual_evidence_withdrawals" &&
        request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([]);
    }

    if (url.pathname === "/rest/v1/business_assessment_manual_evidence_retention_events" &&
        request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([]);
    }

    if (url.pathname === "/rest/v1/business_assessments" &&
        request.method === "GET") {
      if (!bearerPresent || apiKey !== "sb_publishable_test_only") {
        return json({ error: "missing authorization" }, 401);
      }
      return json([
        { id: "runtime-assessment-1", business_name: "Runtime Synthetic Business" }
      ]);
    }

    if (url.pathname === "/auth/v1/logout" && request.method === "POST") {
      return new Response(null, { status: 204 });
    }

    return json({ error: "unexpected Supabase request" }, 404);
  })();
}

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.jsonc"
      },
      remoteBindings: false,
      miniflare: {
        bindings: {
          APP_ORIGIN: "https://admin.example.test",
          SUPABASE_URL: "https://project.example.supabase.co",
          SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
          ADMIN_LOGIN_RATE_LIMIT_SECRET: "runtime-test-login-rate-limit-secret-with-32-byte-minimum"
        },
        serviceBindings: {
          SUPABASE_UPSTREAM: supabaseMock
        }
      }
    })
  ],
  test: {
    include: ["tests/**/*.runtime.spec.mjs"],
    testTimeout: 15000,
    hookTimeout: 15000,
    fileParallelism: false
  }
});
