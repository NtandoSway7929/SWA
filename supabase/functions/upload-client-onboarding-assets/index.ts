import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://swayphics.co.za",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};
const BUCKET = "swayphics-client-files";
const MAX_FILES = 20;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_BATCH_BYTES = 100 * 1024 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
const ALLOWED = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "application/pdf", "application/zip", "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword"
]);

async function readLimitedMultipart(req: Request) {
  const chunks: Uint8Array[] = [];
  const reader = req.body?.getReader();
  if (!reader) return { ok: false as const, reason: "empty" as const };

  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_BATCH_BYTES + MAX_MULTIPART_OVERHEAD_BYTES) {
        await reader.cancel();
        return { ok: false as const, reason: "too_large" as const };
      }
      chunks.push(part.value);
    }
  } catch {
    return { ok: false as const, reason: "invalid" as const };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const headers = new Headers(req.headers);
  headers.delete("content-length");
  try {
    const bounded = new Request(req.url, {
      method: "POST",
      headers,
      body: bytes
    });
    return { ok: true as const, form: await bounded.formData() };
  } catch {
    return { ok: false as const, reason: "invalid" as const };
  }
}

export function onboardingAssetMatchesMime(type: string, bytes: Uint8Array) {
  const mime = String(type || "").trim().toLowerCase();
  const has = (signature: number[]) =>
    bytes.length >= signature.length &&
    signature.every((value, index) => bytes[index] === value);

  if (mime === "application/pdf") {
    return new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  }
  if (mime === "image/jpeg") return has([0xff, 0xd8, 0xff]);
  if (mime === "image/png") return has([137, 80, 78, 71, 13, 10, 26, 10]);
  if (mime === "image/gif") {
    const signature = new TextDecoder().decode(bytes.slice(0, 6));
    return signature === "GIF87a" || signature === "GIF89a";
  }
  if (mime === "image/webp") {
    return has([0x52, 0x49, 0x46, 0x46]) &&
      new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  }
  if (
    mime === "application/zip" ||
    mime === "application/x-zip-compressed" ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return has([0x50, 0x4b, 0x03, 0x04]) ||
      has([0x50, 0x4b, 0x05, 0x06]) ||
      has([0x50, 0x4b, 0x07, 0x08]);
  }
  if (mime === "application/msword") {
    return has([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  }
  return false;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}
function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "file";
}
async function tokenClient(token: string) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(
    supabaseUrl,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!publicKey) return null;

  // Use the same database-side token validation as the client portal itself.
  // This keeps uploads aligned with get_client_portal and avoids maintaining
  // a second, subtly different token-verification implementation here.
  // The RPC is intentionally called with the public role: its EXECUTE grant
  // is available to anon, not service_role, and the private token is the
  // authorization credential for this narrowly scoped portal operation.
  const portalClient = createClient(supabaseUrl, publicKey);
  const { data, error } = await portalClient.rpc("get_client_portal", { p_token: token });
  const clientId = data?.ok === true ? data.client?.id : null;
  if (error || !clientId) return null;

  return { admin, clientId };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.headers.get("origin") && req.headers.get("origin") !== "https://swayphics.co.za") return json({ ok: false, error: "Origin not allowed." }, 403);
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);

  const uploadedPaths: string[] = [];
  try {
    const multipart = await readLimitedMultipart(req);
    if (!multipart.ok) {
      const tooLarge = multipart.reason === "too_large";
      return json({
        ok: false,
        error: tooLarge
          ? "The selected files exceed the 100 MB upload limit."
          : "The uploaded form data could not be read."
      }, tooLarge ? 413 : 400);
    }
    const form = multipart.form;
    const token = String(form.get("token") || "").trim();
    if (!token) return json({ ok: false, error: "Portal token required." }, 400);
    const auth = await tokenClient(token);
    if (!auth) return json({ ok: false, error: "Invalid or expired portal link." }, 403);

    const files = form.getAll("files").filter((value): value is File => value instanceof File);
    if (!files.length) return json({ ok: false, error: "No files selected." }, 400);
    if (files.length > MAX_FILES) return json({ ok: false, error: "You can upload up to 20 files at a time." }, 400);
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_BATCH_BYTES) return json({ ok: false, error: "The selected files exceed the 100 MB batch limit." }, 400);

    const preparedFiles: { file: File; type: string }[] = [];
    for (const file of files) {
      const type = String(file.type || "").trim().toLowerCase();
      if (!file.size) return json({ ok: false, error: safeName(file.name) + " is empty." }, 400);
      if (file.size > MAX_FILE_BYTES) return json({ ok: false, error: safeName(file.name) + " is larger than 15 MB." }, 400);
      if (!ALLOWED.has(type)) return json({ ok: false, error: safeName(file.name) + " is not a supported file type." }, 400);

      const signature = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      if (
        signature.byteLength === 0 ||
        !onboardingAssetMatchesMime(type, signature)
      ) {
        return json({
          ok: false,
          error: safeName(file.name) + " does not match its declared file type."
        }, 400);
      }
      preparedFiles.push({ file, type });
    }

    const onboarding = await auth.admin.from("client_onboarding").select("id")
      .eq("client_id", auth.clientId).maybeSingle();
    if (onboarding.error) throw new Error("We could not prepare your onboarding record. Please try again.");

    const { data: client, error: clientError } = await auth.admin.from("clients")
      .select("business_name").eq("id", auth.clientId).single();
    if (clientError || !client) throw new Error("The client record could not be verified.");

    const uploaded = [];
    for (const prepared of preparedFiles) {
      const { file, type } = prepared;
      const path = auth.clientId + "/" + crypto.randomUUID() + "-" + safeName(file.name);
      const { error: storageError } = await auth.admin.storage.from(BUCKET).upload(path, file, {
        contentType: type, cacheControl: "3600", upsert: false
      });
      if (storageError) throw new Error("Could not upload " + file.name + ". " + storageError.message);
      uploadedPaths.push(path);

      const { data: row, error: rowError } = await auth.admin.from("client_onboarding_assets").insert({
        client_id: auth.clientId,
        onboarding_id: onboarding.data?.id ?? null,
        file_path: path,
        original_name: String(file.name || "file").replace(/[\r\n\0]/g, "").slice(0, 255),
        mime_type: type,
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
    console.error("Client onboarding asset upload failed.", error);
    return json({ ok: false, error: error instanceof Error ? error.message : "Upload failed. Please try again." }, 500);
  }
});
