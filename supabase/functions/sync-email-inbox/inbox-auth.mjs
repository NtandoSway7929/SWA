import { requireAal2Session } from "../_shared/admin-aal2.mjs";
// Keep browser-admin authorization separate from the private scheduled-ingestion credential.
const ADMIN_ROLES = new Set(["owner", "team_member"]);

export async function authorizeInboxSync({
  accessToken,
  authClient,
  serviceClient,
}) {
  const looksLikeJwt = String(accessToken || "").split(".").length === 3;
  const userResult = looksLikeJwt
    ? await authClient.auth.getUser(accessToken)
    : null;
  const user = userResult && !userResult.error
    ? userResult.data?.user
    : null;

  if (user?.id) {
    const aal2 = await requireAal2Session(authClient, accessToken, user.id);
    if (!aal2.ok) {
      return {
        authorized: false,
        status: aal2.status,
        error: aal2.error,
      };
    }

    const adminResult = await serviceClient
      .from("admin_users")
      .select("user_id,role,active")
      .eq("user_id", user.id)
      .eq("active", true)
      .maybeSingle();

    if (adminResult.error) {
      throw adminResult.error;
    }

    const admin = adminResult.data;
    if (
      !admin ||
      admin.user_id !== user.id ||
      admin.active !== true ||
      !ADMIN_ROLES.has(String(admin.role || ""))
    ) {
      return {
        authorized: false,
        status: 403,
        error: "An active Swayphics admin account is required.",
      };
    }

    return {
      authorized: true,
      isAuthenticatedUser: true,
      userId: user.id,
    };
  }

  // Scheduled ingestion uses a random token held only in Supabase Vault.
  // The RPC is executable only by this function's service-role client.
  const scheduledResult = await serviceClient.rpc(
    "verify_swayphics_email_sync_cron_token",
    { p_token: accessToken },
  );

  if (scheduledResult.error || scheduledResult.data !== true) {
    return {
      authorized: false,
      status: 401,
      error: "Your admin session is invalid or expired.",
    };
  }

  return {
    authorized: true,
    isAuthenticatedUser: false,
    isScheduled: true,
  };
}
