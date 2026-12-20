/**
 * Verifies a Supabase-issued access token and requires the second-factor
 * authenticator assurance level before privileged Edge Function operations.
 *
 * getClaims(jwt) verifies the token signature (JWKS or the Auth server,
 * depending on the project's signing-key configuration). Do not replace this
 * with an unverified local JWT decode.
 */
export async function requireAal2Session(authClient, accessToken, expectedUserId) {
  if (
    typeof accessToken !== "string" ||
    accessToken.trim().length < 32 ||
    !authClient?.auth ||
    typeof authClient.auth.getClaims !== "function"
  ) {
    return {
      ok: false,
      status: 401,
      error: "Your administrator session is invalid or expired. Sign in again.",
    };
  }

  try {
    const { data, error } = await authClient.auth.getClaims(accessToken);
    const claims = data?.claims;
    const userId = typeof claims?.sub === "string" ? claims.sub : "";

    if (error || !userId || (expectedUserId && userId !== expectedUserId)) {
      return {
        ok: false,
        status: 401,
        error: "Your administrator session could not be verified. Sign in again.",
      };
    }

    if (claims.aal !== "aal2") {
      return {
        ok: false,
        status: 403,
        error: "Multi-factor verification is required. Complete administrator verification and sign in again.",
      };
    }

    return { ok: true, userId, aal: "aal2" };
  } catch {
    return {
      ok: false,
      status: 401,
      error: "Your administrator session could not be verified. Sign in again.",
    };
  }
}
