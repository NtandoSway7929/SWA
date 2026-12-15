import { createHandler } from "./index.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
}

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

if (!url || !anonKey || !serviceKey) {
  throw new Error("Local Supabase integration variables are missing.");
}

const serviceHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  "Content-Type": "application/json",
};

async function createAuthUser(email: string) {
  const response = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({
      email,
      password: `Local-POC-${crypto.randomUUID()}-Aa9!`,
      email_confirm: true,
    }),
  });
  if (!response.ok) throw new Error(`Local Auth user creation failed: ${response.status}`);
  const user = await response.json();
  return user.id as string;
}

async function signIn(email: string, password: string) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`Local Auth password sign-in failed: ${response.status}`);
  const session = await response.json();
  return session.access_token as string;
}

async function restInsert(table: string, row: Record<string, unknown>) {
  const response = await fetch(`${url}/rest/v1/${table}`, {
    method: "POST",
    headers: { ...serviceHeaders, Prefer: "return=minimal" },
    body: JSON.stringify(row),
  });
  if (!response.ok) throw new Error(`Local fixture insert failed for ${table}: ${response.status}`);
}

async function deleteAuthUser(id: string) {
  await fetch(`${url}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: serviceHeaders,
  });
}

Deno.test("real local Supabase Auth and PostgREST identity integration", async () => {
  const suffix = crypto.randomUUID();
  const editorEmail = `funding-editor-${suffix}@example.test`;
  const nonAdminEmail = `funding-nonadmin-${suffix}@example.test`;
  const editorPassword = `Editor-${suffix}-Aa9!`;
  const nonAdminPassword = `NonAdmin-${suffix}-Aa9!`;
  let editorId = "";
  let nonAdminId = "";

  try {
    editorId = await createAuthUser(editorEmail);
    nonAdminId = await createAuthUser(nonAdminEmail);

    const signInUser = async (email: string, password: string) => {
      const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) throw new Error(`Local Auth sign-in failed: ${response.status}`);
      return (await response.json()).access_token as string;
    };

    const editorToken = await signInUser(editorEmail, editorPassword);
    const nonAdminToken = await signInUser(nonAdminEmail, nonAdminPassword);

    await restInsert("admin_users", { user_id: editorId, active: true });
    await restInsert("funding_directory_poc_memberships", {
      user_id: editorId,
      permission: "editor",
      active: true,
    });

    const handler = createHandler({
      env: (name) => ({
        SUPABASE_URL: url,
        SUPABASE_ANON_KEY: anonKey,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey,
      }[name] ?? ""),
      fetcher: fetch,
    });

    const invoke = (token: string, body: Record<string, unknown>) =>
      handler(new Request(`${url}/functions/v1/funding-directory-poc`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }));

    const allowed = await invoke(editorToken, {
      action: "editor-check",
      actor_id: nonAdminId,
    });
    const allowedBody = await allowed.json();
    assertEquals(allowed.status, 200);
    assertEquals(allowedBody.actor_id, editorId);
    assertEquals(allowedBody.actor_id === nonAdminId, false);

    const wrongPermission = await invoke(editorToken, { action: "publisher-check" });
    assertEquals(wrongPermission.status, 403);

    const notAdmin = await invoke(nonAdminToken, { action: "editor-check" });
    assertEquals(notAdmin.status, 403);

    const invalidToken = await invoke("not-a-real-local-access-token", {
      action: "editor-check",
    });
    assertEquals(invalidToken.status, 401);
  } finally {
    if (editorId) {
      await fetch(`${url}/rest/v1/funding_directory_poc_memberships?user_id=eq.${editorId}`, {
        method: "DELETE",
        headers: serviceHeaders,
      });
      await fetch(`${url}/rest/v1/admin_users?user_id=eq.${editorId}`, {
        method: "DELETE",
        headers: serviceHeaders,
      });
      await deleteAuthUser(editorId);
    }
    if (nonAdminId) await deleteAuthUser(nonAdminId);
  }
});
