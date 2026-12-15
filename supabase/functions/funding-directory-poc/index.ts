// Funding directory identity POC. Isolated, read-only authorization probe.
// No programme data is read or mutated by this endpoint.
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

    // The caller's actor_id is intentionally ignored. Identity comes only from Auth.
    const action = body.action;
    if (action !== "editor-check" && action !== "publisher-check") {
      return json({ error: "Unsupported action." }, 400);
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
    if (typeof user?.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(user.id)) {
      return json({ error: "Unauthenticated." }, 401);
    }

    const headers = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    };
    const query = async (path: string) => {
      const response = await deps.fetcher(`${supabaseUrl}/rest/v1/${path}`, { headers });
      if (!response.ok) throw new Error("Authorization lookup failed");
      return await response.json();
    };

    try {
      const admins = await query(`admin_users?user_id=eq.${encodeURIComponent(user.id)}&active=eq.true&select=user_id&limit=1`);
      if (!Array.isArray(admins) || admins.length !== 1) {
        return json({ error: "Forbidden." }, 403);
      }

      const permission = action === "editor-check" ? "editor" : "publisher";
      const memberships = await query(
        `funding_directory_poc_memberships?user_id=eq.${encodeURIComponent(user.id)}&permission=eq.${permission}&active=eq.true&select=user_id&limit=1`,
      );
      if (!Array.isArray(memberships) || memberships.length !== 1) {
        return json({ error: "Forbidden." }, 403);
      }

      return json({ ok: true, actor_id: user.id, permission });
    } catch {
      // Fail closed. Never include upstream error bodies or credentials.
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
