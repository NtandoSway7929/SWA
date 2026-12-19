import { createClient } from "jsr:@supabase/supabase-js@2.120.1";

const ALLOWED_ORIGINS = new Set(["https://clients.swayphics.co.za", "https://swayphics.co.za"]);
function withPortalCors(response: Response, origin: string | null) {
  const headers = new Headers(response.headers);
  if (origin && ALLOWED_ORIGINS.has(origin)) { headers.set("Access-Control-Allow-Origin", origin); headers.set("Vary", "Origin"); }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
const cors = {
  "Access-Control-Allow-Origin": "https://clients.swayphics.co.za",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-client-portal-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};
const BUCKET = "swayphics-client-files";
const MAX_FILES = 20;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_BATCH_BYTES = 32 * 1024 * 1024;
const MAX_REQUEST_BODY_BYTES = MAX_BATCH_BYTES + 256 * 1024;
const ALLOWED = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "application/pdf", "application/zip", "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword"
]);

class RequestBodyTooLargeError extends Error {
  constructor() {
    super("The upload request exceeds the 32 MB batch limit.");
    this.name = "RequestBodyTooLargeError";
  }
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      ...extraHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}
function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "file";
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function readBoundedRequestBody(req: Request, maxBytes: number): Promise<Uint8Array> {
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new RequestBodyTooLargeError();
  }

  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      totalBytes += part.value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new RequestBodyTooLargeError();
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function startsWithBytes(bytes: Uint8Array, signature: number[]) {
  return signature.every((value, index) => bytes[index] === value);
}

function asciiAt(bytes: Uint8Array, offset: number, value: string) {
  return Array.from(value).every((character, index) =>
    bytes[offset + index] === character.charCodeAt(0)
  );
}

async function hasAllowedFileSignature(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const type = file.type.toLowerCase();

  if (type === "image/jpeg") return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
  if (type === "image/png") return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "image/webp") return asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP");
  if (type === "image/gif") return asciiAt(bytes, 0, "GIF87a") || asciiAt(bytes, 0, "GIF89a");
  if (type === "application/pdf") return asciiAt(bytes, 0, "%PDF-");

  if (type === "application/zip" || type === "application/x-zip-compressed" ||
      type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
      startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
      startsWithBytes(bytes, [0x50, 0x4b, 0x07, 0x08]);
  }

  if (type === "application/msword") {
    return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }

  return false;
}

async function tokenClient(token: string) {
  if (token.length < 32 || token.length > 512) return null;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Server configuration is unavailable.");
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
  });
  const tokenHash = await sha256Hex(token);
  const { data, error } = await admin.from("client_portal_tokens")
    .select("id,client_id,active,expires_at")
    .eq("token_hash", tokenHash)
    .eq("active", true)
    .maybeSingle();

  if (error || !data || data.active !== true) return null;
  if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) return null;

  return {
    admin,
    clientId: String(data.client_id),
    portalTokenId: String(data.id),
    tokenHash
  };
}

async function handleRequest(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.headers.get("origin") && !ALLOWED_ORIGINS.has(req.headers.get("origin")!)) return json({ ok: false, error: "Origin not allowed." }, 403);
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);

  const uploadedPaths: string[] = [];
  try {
    const token = String(req.headers.get("x-client-portal-token") || "").trim();
    if (!token) return json({ ok: false, error: "Portal token required." }, 400);

    // Authenticate from the header before reading or parsing the multipart body.
    const auth = await tokenClient(token);
    if (!auth) return json({ ok: false, error: "Invalid or expired portal link." }, 403);

    const { data: rateRows, error: rateError } = await auth.admin.rpc(
      "consume_client_portal_action_rate_limit",
      {
        p_token_hash: auth.tokenHash,
        p_action: "upload-assets",
        p_limit: 3,
        p_window_seconds: 60
      }
    );
    const rate = Array.isArray(rateRows) ? rateRows[0] : null;
    if (rateError || !rate || typeof rate.allowed !== "boolean") {
      throw new Error("The upload security limit could not be checked.");
    }
    if (!rate.allowed) {
      return json(
        { ok: false, error: "Too many upload attempts. Try again shortly." },
        429,
        { "Retry-After": String(Math.max(1, Number(rate.retry_after_seconds || 1))) }
      );
    }

    // Record token activity only after the upload attempt passes its limit.
    await auth.admin.from("client_portal_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", auth.portalTokenId);

    const requestBody = await readBoundedRequestBody(req, MAX_REQUEST_BODY_BYTES);
    const formBody = new ArrayBuffer(requestBody.byteLength);
    new Uint8Array(formBody).set(requestBody);
    const formHeaders = new Headers(req.headers);
    formHeaders.delete("content-length");

    let form: FormData;
    try {
      form = await new Request(req.url, {
        method: "POST",
        headers: formHeaders,
        body: formBody
      }).formData();
    } catch {
      return json({ ok: false, error: "A valid multipart upload is required." }, 400);
    }

    const files = form.getAll("files").filter((value): value is File => value instanceof File);
    if (!files.length) return json({ ok: false, error: "No files selected." }, 400);
    if (files.length > MAX_FILES) return json({ ok: false, error: "You can upload up to 20 files at a time." }, 400);
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_BATCH_BYTES) return json({ ok: false, error: "The selected files exceed the 32 MB batch limit." }, 400);

    for (const file of files) {
      const type = file.type || "application/octet-stream";
      if (!file.size) return json({ ok: false, error: file.name + " is empty." }, 400);
      if (file.size > MAX_FILE_BYTES) return json({ ok: false, error: file.name + " is larger than 15 MB." }, 400);
      if (!ALLOWED.has(type)) return json({ ok: false, error: file.name + " is not a supported file type." }, 400);
      if (!await hasAllowedFileSignature(file)) {
        return json({ ok: false, error: file.name + " does not match its declared file type." }, 400);
      }
    }

    const onboarding = await auth.admin.from("client_onboarding").select("id")
      .eq("client_id", auth.clientId).maybeSingle();
    if (onboarding.error) throw new Error("We could not prepare your onboarding record. Please try again.");

    const { data: client, error: clientError } = await auth.admin.from("clients")
      .select("business_name").eq("id", auth.clientId).single();
    if (clientError || !client) throw new Error("The client record could not be verified.");

    const uploaded = [];
    for (const file of files) {
      const path = auth.clientId + "/" + crypto.randomUUID() + "-" + safeName(file.name);
      const { error: storageError } = await auth.admin.storage.from(BUCKET).upload(path, file, {
        contentType: file.type || "application/octet-stream", cacheControl: "3600", upsert: false
      });
      if (storageError) throw new Error("Could not upload " + file.name + ". " + storageError.message);
      uploadedPaths.push(path);

      const { data: row, error: rowError } = await auth.admin.from("client_onboarding_assets").insert({
        client_id: auth.clientId,
        onboarding_id: onboarding.data?.id ?? null,
        file_path: path,
        original_name: file.name.slice(0, 255),
        mime_type: file.type || "application/octet-stream",
        size_bytes: file.size
      }).select("id,original_name,mime_type,size_bytes,created_at").single();
      if (rowError || !row) throw new Error("The upload could not be registered for " + file.name + ".");
      uploaded.push(row);
    }

    const batchId = crypto.randomUUID();
    const { data: admins } = await auth.admin.from("admin_users").select("user_id").eq("active", true);
    await Promise.all((admins || []).map((admin: { user_id: string }) =>
      auth.admin.rpc("create_admin_notification", {
        p_recipient_id: admin.user_id,
        p_actor_id: null,
        p_type: "info",
        p_event_type: "portal.assets_uploaded",
        p_title: "New client business assets",
        p_message: client.business_name + " uploaded " + uploaded.length + " onboarding asset" + (uploaded.length === 1 ? "" : "s") + ".",
        p_entity_type: "client",
        p_entity_id: auth.clientId,
        p_view: "clients",
        p_dedupe_key: "portal-assets:" + batchId + ":" + admin.user_id
      })
    ));

    return json({ ok: true, files: uploaded, received_count: uploaded.length });
  } catch (error) {
    if (uploadedPaths.length) {
      try {
        const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        await admin.storage.from(BUCKET).remove(uploadedPaths);
        await admin.from("client_onboarding_assets").delete().in("file_path", uploadedPaths);
      } catch (cleanupError) {
        console.error("Onboarding asset rollback failed.", cleanupError);
      }
    }
    if (error instanceof RequestBodyTooLargeError) {
      return json({ ok: false, error: "The upload request exceeds the 32 MB batch limit." }, 413);
    }
    console.error("Client onboarding asset upload failed.", error);
    return json({ ok: false, error: error instanceof Error ? error.message : "Upload failed. Please try again." }, 500);
  }
}

Deno.serve(async (req: Request) =>
  withPortalCors(await handleRequest(req), req.headers.get("origin"))
);
