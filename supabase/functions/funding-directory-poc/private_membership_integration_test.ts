function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

if (!url || !anonKey || !serviceKey) {
  throw new Error("Local Supabase integration variables are missing.");
}

const rpcPath = `${url}/rest/v1/rpc/funding_directory_authorize_poc`;
const fixtureActor = "41000000-0000-4000-8000-000000000001";

Deno.test("private membership authorization RPC is server-only over the local Data API", async () => {
  const callRpc = async (key: string, token: string, actorId: string, permission: string) =>
    await fetch(rpcPath, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_actor_id: actorId, p_permission: permission }),
    });

  const editor = await callRpc(serviceKey, serviceKey, fixtureActor, "editor");
  assertEquals(editor.status, 200, "service-role editor lookup status");
  assertEquals(await editor.json(), true, "active editor lookup");

  const publisher = await callRpc(serviceKey, serviceKey, fixtureActor, "publisher");
  assertEquals(publisher.status, 200, "service-role publisher lookup status");
  assertEquals(await publisher.json(), false, "inactive publisher membership lookup");

  const unknown = await callRpc(
    serviceKey,
    serviceKey,
    "41000000-0000-4000-8000-000000000002",
    "editor",
  );
  assertEquals(unknown.status, 200, "non-admin lookup status");
  assertEquals(await unknown.json(), false, "non-admin membership lookup");

  const anonymous = await callRpc(anonKey, anonKey, fixtureActor, "editor");
  assertEquals(anonymous.ok, false, "anonymous caller must not execute RPC");

  const suffix = crypto.randomUUID();
  const email = `funding-private-rpc-denied-${suffix}@example.test`;
  const password = `Private-Rpc-${suffix}-Aa9!`;
  const serviceHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
  let userId = "";

  try {
    const created = await fetch(`${url}/auth/v1/admin/users`, {
      method: "POST",
      headers: serviceHeaders,
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    if (!created.ok) throw new Error(`Could not create local synthetic user: ${created.status}`);
    userId = (await created.json()).id as string;

    const signedIn = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!signedIn.ok) throw new Error(`Could not sign in local synthetic user: ${signedIn.status}`);
    const accessToken = (await signedIn.json()).access_token as string;

    const authenticated = await callRpc(anonKey, accessToken, fixtureActor, "editor");
    assertEquals(authenticated.ok, false, "ordinary authenticated caller must not execute RPC");
  } finally {
    if (userId) {
      await fetch(`${url}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: serviceHeaders,
      });
    }
  }
});
