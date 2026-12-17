// Funding directory identity, draft and publication POC.
// State-changing operations use fixed service-role-only database transactions.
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

const DRAFT_TEXT_LIMITS: Record<string, number> = {
  funder_name: 160,
  funder_website: 500,
  programme_name: 200,
  summary: 3000,
  instrument_type: 80,
  opportunity_status: 80,
  official_programme_url: 1000,
  private_notes: 5000,
};

function validHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function readDraftFields(body: Record<string, unknown>): Record<string, unknown> | null {
  for (const [field, maxLength] of Object.entries(DRAFT_TEXT_LIMITS)) {
    if (field === "private_notes" && body[field] === undefined) continue;
    const value = body[field];
    if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) return null;
  }

  if (!validHttpsUrl(body.funder_website as string) ||
      !validHttpsUrl(body.official_programme_url as string)) return null;

  if (!Array.isArray(body.geographic_scope) ||
      body.geographic_scope.length < 1 ||
      body.geographic_scope.length > 20 ||
      !body.geographic_scope.every((item) =>
        typeof item === "string" && item.trim().length > 0 && item.length <= 80
      )) return null;

  if (typeof body.last_verified_at !== "string" ||
      !Number.isFinite(Date.parse(body.last_verified_at))) return null;

  const sourceEvidence = body.source_evidence === undefined ? {} : body.source_evidence;
  if (!sourceEvidence || typeof sourceEvidence !== "object" || Array.isArray(sourceEvidence)) return null;

  return {
    p_funder_name: body.funder_name,
    p_funder_website: body.funder_website,
    p_programme_name: body.programme_name,
    p_summary: body.summary,
    p_instrument_type: body.instrument_type,
    p_geographic_scope: body.geographic_scope,
    p_opportunity_status: body.opportunity_status,
    p_official_programme_url: body.official_programme_url,
    p_last_verified_at: body.last_verified_at,
    p_private_notes: typeof body.private_notes === "string" ? body.private_notes : "",
    p_source_evidence: sourceEvidence,
  };
}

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
    const supportedActions = [
      "editor-check", "publisher-check", "publish-revision",
      "create-draft", "update-draft", "submit-revision", "review-revision",
      "create-followup-revision", "withdraw-programme",
    ];
    if (typeof action !== "string" || !supportedActions.includes(action)) {
      return json({ error: "Unsupported action." }, 400);
    }

    let revisionId = "";
    let programmeId = "";
    let reviewerNotes = "";
    let reviewDecision = "";
    let withdrawalReason = "";
    let parentRevisionId = "";
    let draftFields: Record<string, unknown> | null = null;

    if (action === "publish-revision" || action === "update-draft" ||
        action === "submit-revision" || action === "review-revision" ||
        action === "withdraw-programme") {
      if (typeof body.revision_id !== "string" || !UUID_PATTERN.test(body.revision_id)) {
        return json({ error: "A valid revision identifier is required." }, 400);
      }
      revisionId = body.revision_id;
    }

    if (action === "create-followup-revision") {
      if (typeof body.parent_revision_id !== "string" || !UUID_PATTERN.test(body.parent_revision_id)) {
        return json({ error: "A valid parent revision identifier is required." }, 400);
      }
      parentRevisionId = body.parent_revision_id;
    }

    if (action === "withdraw-programme") {
      if (typeof body.withdrawal_reason !== "string" ||
          body.withdrawal_reason.trim().length === 0 ||
          body.withdrawal_reason.length > 1000) {
        return json({ error: "A private withdrawal reason of 1 to 1,000 characters is required." }, 400);
      }
      withdrawalReason = body.withdrawal_reason;
    }

    if (action === "create-draft") {
      if (typeof body.programme_id !== "string" || !UUID_PATTERN.test(body.programme_id)) {
        return json({ error: "A valid programme identifier is required." }, 400);
      }
      programmeId = body.programme_id;
    }

    if (action === "publish-revision") {
      if (body.reviewer_notes !== undefined &&
          (typeof body.reviewer_notes !== "string" || body.reviewer_notes.length > 1000)) {
        return json({ error: "Reviewer notes must be text of no more than 1,000 characters." }, 400);
      }
      reviewerNotes = typeof body.reviewer_notes === "string" ? body.reviewer_notes : "";
    }

    if (action === "review-revision") {
      if (body.decision !== "rejected" && body.decision !== "changes_requested") {
        return json({ error: "A valid review decision is required." }, 400);
      }
      if (typeof body.reviewer_notes !== "string" ||
          body.reviewer_notes.trim().length === 0 ||
          body.reviewer_notes.length > 1000) {
        return json({ error: "A private review reason of 1 to 1,000 characters is required." }, 400);
      }
      reviewDecision = body.decision;
      reviewerNotes = body.reviewer_notes;
    }

    if (action === "create-draft" || action === "update-draft") {
      draftFields = readDraftFields(body);
      if (!draftFields) return json({ error: "Draft fields are missing or invalid." }, 400);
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

    let rpcName = "";
    let rpcBody: Record<string, unknown> = {};
    let successStatus = "";

    if (action === "publish-revision") {
      rpcName = "funding_directory_publish_revision_poc";
      rpcBody = {
        p_revision_id: revisionId,
        p_reviewer_id: user.id,
        p_reviewer_notes: reviewerNotes,
      };
      successStatus = "published";
    } else if (action === "create-draft") {
      rpcName = "funding_directory_create_draft_poc";
      rpcBody = {
        p_programme_id: programmeId,
        p_editor_id: user.id,
        ...draftFields,
      };
      successStatus = "draft";
    } else if (action === "update-draft") {
      rpcName = "funding_directory_update_draft_poc";
      rpcBody = {
        p_revision_id: revisionId,
        p_editor_id: user.id,
        ...draftFields,
      };
      successStatus = "draft";
    } else if (action === "submit-revision") {
      rpcName = "funding_directory_submit_revision_poc";
      rpcBody = { p_revision_id: revisionId, p_editor_id: user.id };
      successStatus = "pending_review";
    } else if (action === "review-revision") {
      rpcName = "funding_directory_review_revision_poc";
      rpcBody = {
        p_revision_id: revisionId,
        p_reviewer_id: user.id,
        p_decision: reviewDecision,
        p_reviewer_notes: reviewerNotes,
      };
      successStatus = reviewDecision;
    } else if (action === "create-followup-revision") {
      rpcName = "funding_directory_create_followup_revision_poc";
      rpcBody = {
        p_parent_revision_id: parentRevisionId,
        p_editor_id: user.id,
      };
      successStatus = "draft";
    } else if (action === "withdraw-programme") {
      rpcName = "funding_directory_withdraw_programme_poc";
      rpcBody = {
        p_revision_id: revisionId,
        p_publisher_id: user.id,
        p_withdrawal_reason: withdrawalReason,
      };
      successStatus = "withdrawn";
    }

    if (rpcName) {
      try {
        const rpcResponse = await deps.fetcher(
          `${supabaseUrl}/rest/v1/rpc/${rpcName}`,
          { method: "POST", headers, body: JSON.stringify(rpcBody) },
        );
        if (!rpcResponse.ok) {
          let errorCode = "";
          try {
            const errorBody = await rpcResponse.json();
            errorCode = typeof errorBody?.code === "string" ? errorBody.code : "";
          } catch {
            // Do not expose upstream error bodies.
          }
          if (errorCode === "42501") return json({ error: "An active funding-directory permission is required." }, 403);
          if (errorCode === "P0001") return json({ error: "This funding-directory item cannot be changed in its current state." }, 409);
          if (errorCode === "22023") return json({ error: "The supplied operation details are invalid." }, 400);
          console.error("Funding directory transaction RPC returned HTTP", rpcResponse.status);
          return json({ error: "Funding directory service unavailable." }, 503);
        }

        const result = await rpcResponse.json();
        if (typeof result !== "string" || !UUID_PATTERN.test(result)) {
          console.error("Funding directory transaction RPC returned an unexpected identifier");
          return json({ error: "Funding directory service unavailable." }, 503);
        }
        if (revisionId && result !== revisionId) {
          console.error("Funding directory transaction RPC returned an unexpected revision identifier");
          return json({ error: "Funding directory service unavailable." }, 503);
        }
        return json({
          ok: true,
          actor_id: user.id,
          ...(programmeId ? { programme_id: programmeId } : {}),
          revision_id: result,
          status: successStatus,
        });
      } catch (error) {
        console.error("Funding directory transaction request failed:", error instanceof Error ? error.message : "unknown error");
        return json({ error: "Funding directory service unavailable." }, 503);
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
      console.error("Funding directory authorization lookup failed:", error instanceof Error ? error.message : "unknown error");
      return json({ error: "Authorization service unavailable." }, 503);
    }
  };
}
