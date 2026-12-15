// Funding directory authorization and publication POC.
// Publication writes are routed through one fixed, service-role-only transaction RPC.
type Dependencies = {
  env: (name: string) => string;
  fetcher: typeof fetch;
};

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const authHeader = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader);
    if (!match) return json({ error: "Unauthenticated." }, 401);

    const supabaseUrl = deps.env("SUPABASE_URL").replace(/\/$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json({ error: "Authorization service unavailable." }, 503);
    }

    let body: Record<string, unknown>;
    try {
      body = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
    } catch {
      return json({ error: "Invalid request body." }, 400);
    }

    // Client-supplied actor/reviewer identifiers are never trusted.
    const action = body.action;
    if (action !== "editor-check" && action !== "publisher-check" && action !== "publish-revision") {
      return json({ error: "Unsupported action." }, 400);
    }

    let revisionId = "";
    let reviewerNotes = "";
    if (action === "publish-revision") {
      if (typeof body.revision_id !== "string" || !UUID_PATTERN.test(body.revision_id)) {
        return json({ error: "A valid revision identifier is required." }, 400);
      }
      if (body.reviewer_notes !== undefined &&
          (typeof body.reviewer_notes !== "string" || body.reviewer_notes.length > 1000)) {
        return json({ error: "Reviewer notes must be text of no more than 1,000 characters." }, 400);
      }
      revisionId = body.revision_id;
      reviewerNotes = typeof body.reviewer_notes === "string" ? body.reviewer_notes : "";
    }

    const token = match[1];
    const authResponse = await deps.fetcher(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    }).catch(() => null);

    if (!authResponse?.ok) return json({ error: "Unauthenticated." }, 401);

    let user: { id?: string };
    try {
      user = await authResponse.json();
    } catch {
      return json({ error: "Unauthenticated." }, 401);
    }
    if (typeof user?.id !== "string" || !UUID_PATTERN.test(user.id)) {
      return json({ error: "Unauthenticated." }, 401);
    }

    const headers = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    };

    if (action === "publish-revision") {
      // The transaction RPC re-checks administrator status, publisher membership,
      // submitter/reviewer separation and revision state while holding row locks.
      try {
        const publishResponse = await deps.fetcher(
          `${supabaseUrl}/rest/v1/rpc/funding_directory_publish_revision_poc`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              p_revision_id: revisionId,
              p_reviewer_id: user.id,
              p_reviewer_notes: reviewerNotes,
            }),
          },
        );
        if (!publishResponse.ok) {
          let errorCode = "";
          try {
            const errorBody = await publishResponse.json();
            errorCode = typeof errorBody?.code === "string" ? errorBody.code : "";
          } catch {
            // Do not expose upstream error bodies.
          }
          if (errorCode === "42501") return json({ error: "An active funding-directory publisher account is required." }, 403);
          if (errorCode === "P0001") return json({ error: "This revision cannot be published in its current state." }, 409);
          console.error("Funding directory publication RPC returned HTTP", publishResponse.status);
          return json({ error: "Publication service unavailable." }, 503);
        }

        const publishedId = await publishResponse.json();
        if (publishedId !== revisionId) {
          console.error("Funding directory publication RPC returned an unexpected revision identifier");
          return json({ error: "Publication service unavailable." }, 503);
        }
        return json({ ok: true, actor_id: user.id, revision_id: publishedId, status: "published" });
      } catch (error) {
        console.error("Funding directory publication request failed:", error instanceof Error ? error.message : "unknown error");
        return json({ error: "Publication service unavailable." }, 503);
      }
    }

    try {
      const permission = action === "editor-check" ? "editor" : "publisher";
      const authorizationResponse = await deps.fetcher(
        `${supabaseUrl}/rest/v1/rpc/funding_directory_authorize_poc`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ p_actor_id: user.id, p_permission: permission }),
        },
      );
      if (!authorizationResponse.ok) {
        console.error("Funding directory authorization RPC returned HTTP", authorizationResponse.status);
        throw new Error("Authorization lookup failed");
      }
      const authorized = await authorizationResponse.json();
      if (authorized !== true) return json({ error: "Forbidden." }, 403);

      return json({ ok: true, actor_id: user.id, permission });
    } catch (error) {
      // Fail closed. Log only a diagnostic message, never tokens or upstream bodies.
      console.error("Funding directory authorization lookup failed:", error instanceof Error ? error.message : "unknown error");
      return json({ error: "Authorization service unavailable." }, 503);
    }
  };
}

if (import.meta.main) {
  Deno.serve(createHandler({
    env: (name) => Deno.env.get(name) ?? "",
    fetcher: fetch,
  }));
}
