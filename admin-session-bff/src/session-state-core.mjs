const STORAGE_KEY = "encrypted-session-v1";
const ACTIVITY_KEY = "session-last-activity-v1";
const ABSOLUTE_EXPIRY_KEY = "session-absolute-expiry-v1";
const CSRF_HASHES_KEY = "session-csrf-hashes-v1";
const MAX_CSRF_HASHES = 32;
const MINIMUM_ACCESS_TOKEN_REMAINING_MS = 30_000;

function encodeBase64Url(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Session encryption key is not configured.");
  }
  const normalised = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalised + "=".repeat((4 - normalised.length % 4) % 4);
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("Session encryption key is invalid.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  if (bytes.byteLength !== 32) {
    throw new Error("Session encryption key must decode to exactly 32 bytes.");
  }
  return bytes;
}

async function importEncryptionKey(encodedKey) {
  let raw;
  try {
    raw = decodeBase64(encodedKey);
  } catch {
    const configError = new Error("Session encryption is not configured correctly.");
    configError.name = "SessionStoreConfigurationError";
    throw configError;
  }
  try {
    return await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  } catch {
    const configError = new Error("Session encryption is not available.");
    configError.name = "SessionStoreConfigurationError";
    throw configError;
  }
}

async function encryptRecord(record, encodedKey) {
  const key = await importEncryptionKey(encodedKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(record));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return "v1." + encodeBase64Url(iv) + "." + encodeBase64Url(new Uint8Array(ciphertext));
}

async function decryptRecord(value, encodedKey) {
  const parts = typeof value === "string" ? value.split(".") : [];
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Stored session envelope is invalid.");
  const key = await importEncryptionKey(encodedKey);
  let iv;
  let ciphertext;
  try {
    const ivText = parts[1].replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - parts[1].length % 4) % 4);
    const cipherText = parts[2].replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - parts[2].length % 4) % 4);
    const ivBinary = atob(ivText);
    const cipherBinary = atob(cipherText);
    iv = Uint8Array.from(ivBinary, (character) => character.charCodeAt(0));
    ciphertext = Uint8Array.from(cipherBinary, (character) => character.charCodeAt(0));
  } catch {
    throw new Error("Stored session envelope is invalid.");
  }
  if (iv.byteLength !== 12 || ciphertext.byteLength < 17) throw new Error("Stored session envelope is invalid.");

  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  } catch {
    const authenticationError = new Error("Stored session could not be authenticated.");
    authenticationError.name = "SessionAuthenticationError";
    throw authenticationError;
  }

  let record;
  try {
    record = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
  } catch {
    throw new Error("Stored session data is invalid.");
  }
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("Stored session data is invalid.");
  return record;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeStringEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    difference |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function randomToken() {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function validSessionRecord(record) {
  return (
    typeof record.userId === "string" &&
    record.userId.length > 0 &&
    typeof record.accessToken === "string" &&
    record.accessToken.length > 0 &&
    typeof record.refreshToken === "string" &&
    record.refreshToken.length > 0 &&
    Number.isFinite(record.accessTokenExpiresAt)
  );
}

export class SessionStateCore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.storage = ctx.storage.kv;
  }

  clearSession() {
    this.storage.delete(STORAGE_KEY);
    this.storage.delete(ACTIVITY_KEY);
    this.storage.delete(ABSOLUTE_EXPIRY_KEY);
    this.storage.delete(CSRF_HASHES_KEY);
  }

  async readRecord(sealed) {
    try {
      const record = await decryptRecord(sealed, this.env.SESSION_ENCRYPTION_KEY);
      if (!validSessionRecord(record)) throw new Error("Stored session data is invalid.");
      return record;
    } catch (error) {
      // A key mismatch or failed AES-GCM authentication may be recoverable after
      // configuration repair. Preserve the ciphertext and fail closed.
      if (
        error?.name === "SessionStoreConfigurationError" ||
        error?.name === "SessionAuthenticationError"
      ) throw error;
      this.clearSession();
      return null;
    }
  }

  async writeRecord(record) {
    if (!validSessionRecord(record)) throw new Error("Refusing to persist an invalid session record.");
    const sealed = await encryptRecord(record, this.env.SESSION_ENCRYPTION_KEY);
    this.storage.put(STORAGE_KEY, sealed);
  }

  sessionIsExpired(record, now, idleTimeoutMs) {
    const absoluteExpiresAt = Number(this.storage.get(ABSOLUTE_EXPIRY_KEY));
    const lastActivityAt = Number(this.storage.get(ACTIVITY_KEY));
    return (
      !Number.isFinite(absoluteExpiresAt) ||
      !Number.isFinite(lastActivityAt) ||
      now >= absoluteExpiresAt ||
      now - lastActivityAt >= idleTimeoutMs ||
      !Number.isFinite(record.accessTokenExpiresAt) ||
      record.accessTokenExpiresAt <= now
    );
  }

  async createSession(input) {
    const now = Date.now();
    const record = {
      userId: input?.userId,
      accessToken: input?.accessToken,
      refreshToken: input?.refreshToken,
      accessTokenExpiresAt: Number(input?.accessTokenExpiresAt),
    };
    const absoluteExpiresAt = Number(input?.absoluteExpiresAt);
    if (!validSessionRecord(record) || absoluteExpiresAt <= now || record.accessTokenExpiresAt <= now) {
      throw new Error("Refusing to create an invalid or expired session.");
    }
    await this.writeRecord(record);
    this.storage.put(ACTIVITY_KEY, now);
    this.storage.put(ABSOLUTE_EXPIRY_KEY, absoluteExpiresAt);
    this.storage.put(CSRF_HASHES_KEY, []);
    return { ok: true };
  }

  async getValidSession(options = {}) {
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const idleTimeoutMs = Number.isFinite(options.idleTimeoutMs) ? options.idleTimeoutMs : 30 * 60 * 1000;
    const refreshSkewMs = Number.isFinite(options.refreshSkewMs) ? options.refreshSkewMs : 120 * 1000;
    let sealed = this.storage.get(STORAGE_KEY);
    if (typeof sealed !== "string") return { status: "missing" };

    let record;
    try {
      record = await this.readRecord(sealed);
    } catch {
      return { status: "unavailable" };
    }
    if (!record) return { status: "missing" };

    // Decryption yields to Web Crypto. If another request refreshed or deleted
    // the session while this call was suspended, retry against the latest value.
    if (this.storage.get(STORAGE_KEY) !== sealed) return await this.getValidSession(options);
    if (this.sessionIsExpired(record, now, idleTimeoutMs)) {
      this.clearSession();
      return { status: "expired" };
    }

    if (record.accessTokenExpiresAt - now > refreshSkewMs) {
      this.storage.put(ACTIVITY_KEY, now);
      return {
        status: "ok",
        userId: record.userId,
        accessToken: record.accessToken,
        accessTokenExpiresAt: record.accessTokenExpiresAt,
        refreshPending: false,
      };
    }

    // Only near-expiry refreshes take the per-object concurrency gate. This
    // serializes the external refresh request without locking ordinary reads.
    try {
      return await this.ctx.blockConcurrencyWhile(async () => {
        const latestSealed = this.storage.get(STORAGE_KEY);
        if (typeof latestSealed !== "string") return { status: "missing" };
        let latest;
        try {
          latest = await this.readRecord(latestSealed);
        } catch {
          return { status: "unavailable" };
        }
        if (!latest) return { status: "missing" };
        if (this.storage.get(STORAGE_KEY) !== latestSealed) return { status: "unavailable" };
        if (this.sessionIsExpired(latest, now, idleTimeoutMs)) {
          this.clearSession();
          return { status: "expired" };
        }
        if (latest.accessTokenExpiresAt - now > refreshSkewMs) {
          this.storage.put(ACTIVITY_KEY, now);
          return {
            status: "ok",
            userId: latest.userId,
            accessToken: latest.accessToken,
            accessTokenExpiresAt: latest.accessTokenExpiresAt,
            refreshPending: false,
          };
        }

        const canUseCurrentAccessToken = latest.accessTokenExpiresAt - now > MINIMUM_ACCESS_TOKEN_REMAINING_MS;
        const fetchImpl = typeof this.env.AUTH_FETCH === "function" ? this.env.AUTH_FETCH : globalThis.fetch;
        const supabaseUrl = String(this.env.SUPABASE_URL || "").replace(/\/+$/, "");
        const publishableKey = String(this.env.SUPABASE_PUBLISHABLE_KEY || "");
        let response;
        try {
          response = await fetchImpl(
            supabaseUrl + "/auth/v1/token?grant_type=refresh_token",
            {
              method: "POST",
              headers: { apikey: publishableKey, "content-type": "application/json" },
              body: JSON.stringify({ grant_type: "refresh_token", refresh_token: latest.refreshToken }),
              signal: AbortSignal.timeout(8000),
            },
          );
        } catch {
          if (!canUseCurrentAccessToken) return { status: "unavailable" };
          this.storage.put(ACTIVITY_KEY, now);
          return {
            status: "ok",
            userId: latest.userId,
            accessToken: latest.accessToken,
            accessTokenExpiresAt: latest.accessTokenExpiresAt,
            refreshPending: true,
          };
        }

        if (response.status === 400 || response.status === 401) {
          this.clearSession();
          return { status: "expired" };
        }
        if (!response.ok) {
          if (!canUseCurrentAccessToken) return { status: "unavailable" };
          this.storage.put(ACTIVITY_KEY, now);
          return {
            status: "ok",
            userId: latest.userId,
            accessToken: latest.accessToken,
            accessTokenExpiresAt: latest.accessTokenExpiresAt,
            refreshPending: true,
          };
        }

        let refreshed;
        try {
          refreshed = await response.json();
        } catch {
          if (!canUseCurrentAccessToken) return { status: "unavailable" };
          this.storage.put(ACTIVITY_KEY, now);
          return {
            status: "ok",
            userId: latest.userId,
            accessToken: latest.accessToken,
            accessTokenExpiresAt: latest.accessTokenExpiresAt,
            refreshPending: true,
          };
        }

        const expiresIn = Number(refreshed?.expires_in);
        const refreshedExpiry = Number.isFinite(Number(refreshed?.expires_at))
          ? Number(refreshed.expires_at) * 1000
          : now + expiresIn * 1000;
        if (
          typeof refreshed?.access_token !== "string" ||
          !refreshed.access_token ||
          typeof refreshed?.refresh_token !== "string" ||
          !refreshed.refresh_token ||
          !Number.isFinite(expiresIn) ||
          expiresIn <= 0 ||
          !Number.isFinite(refreshedExpiry) ||
          refreshedExpiry <= now
        ) {
          if (!canUseCurrentAccessToken) return { status: "unavailable" };
          this.storage.put(ACTIVITY_KEY, now);
          return {
            status: "ok",
            userId: latest.userId,
            accessToken: latest.accessToken,
            accessTokenExpiresAt: latest.accessTokenExpiresAt,
            refreshPending: true,
          };
        }
        if (refreshed.user?.id && refreshed.user.id !== latest.userId) {
          this.clearSession();
          return { status: "expired" };
        }

        latest.accessToken = refreshed.access_token;
        latest.refreshToken = refreshed.refresh_token;
        latest.accessTokenExpiresAt = refreshedExpiry;
        await this.writeRecord(latest);
        this.storage.put(ACTIVITY_KEY, now);
        return {
          status: "ok",
          userId: latest.userId,
          accessToken: latest.accessToken,
          accessTokenExpiresAt: latest.accessTokenExpiresAt,
          refreshPending: false,
        };
      });
    } catch {
      // Unexpected failures do not make the DO reset or expose its internal error.
      return { status: "unavailable" };
    }
  }

  async issueCsrfToken() {
    const sealed = this.storage.get(STORAGE_KEY);
    const now = Date.now();
    const absoluteExpiresAt = Number(this.storage.get(ABSOLUTE_EXPIRY_KEY));
    const lastActivityAt = Number(this.storage.get(ACTIVITY_KEY));
    if (
      typeof sealed !== "string" ||
      !Number.isFinite(absoluteExpiresAt) ||
      !Number.isFinite(lastActivityAt) ||
      now >= absoluteExpiresAt ||
      now - lastActivityAt >= 30 * 60 * 1000
    ) return null;

    const token = randomToken();
    const tokenHash = await sha256Hex(token);
    if (this.storage.get(STORAGE_KEY) !== sealed) return null;
    const hashes = this.storage.get(CSRF_HASHES_KEY);
    const existing = Array.isArray(hashes) ? hashes : [];
    this.storage.put(CSRF_HASHES_KEY, existing.concat([{ hash: tokenHash, issuedAt: now }]).slice(-MAX_CSRF_HASHES));
    return token;
  }

  async validateCsrfToken(token) {
    if (typeof token !== "string" || token.length < 40 || token.length > 60) return false;
    const now = Date.now();
    const absoluteExpiresAt = Number(this.storage.get(ABSOLUTE_EXPIRY_KEY));
    const lastActivityAt = Number(this.storage.get(ACTIVITY_KEY));
    if (
      typeof this.storage.get(STORAGE_KEY) !== "string" ||
      !Number.isFinite(absoluteExpiresAt) ||
      !Number.isFinite(lastActivityAt) ||
      now >= absoluteExpiresAt ||
      now - lastActivityAt >= 30 * 60 * 1000
    ) return false;
    const candidate = await sha256Hex(token);
    const hashes = this.storage.get(CSRF_HASHES_KEY);
    return Array.isArray(hashes) && hashes.some((entry) =>
      entry &&
      typeof entry.hash === "string" &&
      constantTimeStringEqual(entry.hash, candidate) &&
      Number.isFinite(entry.issuedAt) &&
      entry.issuedAt <= now
    );
  }

  deleteSession() {
    this.clearSession();
    return { ok: true };
  }
}

export const SESSION_STATE_CONSTANTS = Object.freeze({
  storageKey: STORAGE_KEY,
  activityKey: ACTIVITY_KEY,
  absoluteExpiryKey: ABSOLUTE_EXPIRY_KEY,
  csrfHashesKey: CSRF_HASHES_KEY,
  maxCsrfHashes: MAX_CSRF_HASHES,
  minimumAccessTokenRemainingMs: MINIMUM_ACCESS_TOKEN_REMAINING_MS,
});
