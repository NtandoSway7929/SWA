import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorizeInboxSync } from "../supabase/functions/sync-email-inbox/inbox-auth.mjs";

const syncFunctionSource = readFileSync(
  new URL("../supabase/functions/sync-email-inbox/index.ts", import.meta.url),
  "utf8",
);

import {
  getSyncStartUid,
  resolveMatchingThreadMessage,
  selectUidBatch,
} from "../supabase/functions/sync-email-inbox/inbox-helpers.mjs";

test("selectUidBatch sorts, deduplicates, and rejects invalid UIDs", () => {
  assert.deepEqual(
    selectUidBatch([4, "1", 2, 0, -8, "bad", 2, 3.25, null], 3),
    [1, 2, 4],
  );
});

test("selectUidBatch caps work per sync and returns an ascending sequence", () => {
  assert.deepEqual(
    selectUidBatch([14, 12, 13, 11, 10], 2),
    [10, 11],
  );
});

test("selectUidBatch safely handles missing or non-array search results", () => {
  assert.deepEqual(selectUidBatch(null, 10), []);
  assert.deepEqual(selectUidBatch("1:10", 10), []);
  assert.deepEqual(selectUidBatch([], 10), []);
});

test("resolveMatchingThreadMessage respects In-Reply-To candidate priority", () => {
  const inReplyTo = "<original-message@example.test>";
  const reference = "<earlier-message@example.test>";
  const rows = [
    {
      message_id: reference,
      thread_id: "thread-old",
      client_id: null,
      lead_id: "lead-old",
    },
    {
      message_id: inReplyTo,
      thread_id: "thread-current",
      client_id: null,
      lead_id: "lead-current",
    },
  ];

  assert.deepEqual(
    resolveMatchingThreadMessage([inReplyTo, reference], rows),
    rows[1],
  );
});

test("resolveMatchingThreadMessage returns null for unrelated messages", () => {
  assert.equal(
    resolveMatchingThreadMessage(
      ["<unknown@example.test>"],
      [{ message_id: "<other@example.test>", thread_id: "other-thread" }],
    ),
    null,
  );
});

test("resolveMatchingThreadMessage can preserve an unlinked thread without inventing a contact", () => {
  const match = resolveMatchingThreadMessage(
    ["<in-reply-to@example.test>"],
    [{
      message_id: "<in-reply-to@example.test>",
      thread_id: "thread-1",
      client_id: null,
      lead_id: null,
    }],
  );

  assert.equal(match.thread_id, "thread-1");
  assert.equal(match.client_id, null);
  assert.equal(match.lead_id, null);
});

test("getSyncStartUid starts with a bounded recent window for an empty cursor", () => {
  assert.equal(getSyncStartUid(0, 100, 25), 76);
});

test("getSyncStartUid resumes immediately after the cursor", () => {
  assert.equal(getSyncStartUid(75, 100, 25), 76);
});

test("getSyncStartUid recovers when mailbox UIDs reset below the stored cursor", () => {
  assert.equal(getSyncStartUid(900, 12, 10), 3);
});

test("getSyncStartUid handles an empty mailbox and invalid limits safely", () => {
  assert.equal(getSyncStartUid(0, 0, 10), 1);
  assert.equal(getSyncStartUid(0, 10, 0), 1);
});



test("IMAP sync uses bounded role-specific socket timeouts", () => {
  assert.ok(syncFunctionSource.includes("connectionTimeout: IMAP_CONNECTION_TIMEOUT_MS"));
  assert.ok(syncFunctionSource.includes("greetingTimeout: IMAP_GREETING_TIMEOUT_MS"));
  assert.ok(syncFunctionSource.includes("socketTimeout: isAuthenticatedUser"));
  assert.ok(syncFunctionSource.includes("const IMAP_CONNECTION_TIMEOUT_MS = 8000;"));
  assert.ok(syncFunctionSource.includes("const IMAP_GREETING_TIMEOUT_MS = 8000;"));
  assert.ok(syncFunctionSource.includes("const IMAP_SCHEDULED_SOCKET_TIMEOUT_MS = 12000;"));
  assert.ok(syncFunctionSource.includes("const IMAP_MEDIA_SOCKET_TIMEOUT_MS = 30000;"));
  assert.ok(syncFunctionSource.includes("const EXISTING_MEDIA_BACKFILL_BATCH = 1;"));
  assert.ok(syncFunctionSource.includes('client.on("error"'));
});

test("authenticated inbox hydration parses bounded full RFC822 sources instead of fetching MIME parts individually", () => {
  assert.ok(syncFunctionSource.includes('import PostalMime from "npm:postal-mime@4.2.0";'));
  assert.ok(syncFunctionSource.includes("size: isAuthenticatedUser"));
  assert.ok(syncFunctionSource.includes("source: { start: 0, maxLength: MAX_SOURCE_LENGTH }"));
  assert.ok(syncFunctionSource.includes("async function fetchMessageBodyFromMailbox("));
  assert.ok(syncFunctionSource.includes("maxLength: MAX_SOURCE_LENGTH"));
  assert.ok(syncFunctionSource.includes("await PostalMime.parse(sourceBytes"));
  assert.ok(syncFunctionSource.includes('attachmentEncoding: "arraybuffer"'));
  assert.ok(syncFunctionSource.includes("const MAX_SOURCE_LENGTH = 32 * 1024 * 1024;"));
  assert.ok(!syncFunctionSource.includes("imapClient.download("));
  assert.ok(!syncFunctionSource.includes("collectEmailMimeParts"));
});

test("existing inbound media backfill parses full source before marking media processed", () => {
  const backfillStart = syncFunctionSource.indexOf("const storedMessage = await client.fetchOne(");
  const sourceParse = syncFunctionSource.indexOf("const refreshedBody = await fetchMessageBodyFromMailbox(", backfillStart);
  const attachmentStore = syncFunctionSource.indexOf("const refreshedAttachments = await storeEmailAttachments(", sourceParse);
  const completionUpdate = syncFunctionSource.indexOf("media_processed_at: new Date().toISOString()", sourceParse);

  assert.notEqual(backfillStart, -1);
  assert.notEqual(sourceParse, -1);
  assert.notEqual(attachmentStore, -1);
  assert.notEqual(completionUpdate, -1);
  assert.ok(backfillStart < sourceParse);
  assert.ok(sourceParse < attachmentStore);
  assert.ok(attachmentStore < completionUpdate);
  assert.ok(syncFunctionSource.includes("await fetchMessageBodyFromMailbox(\n            client,\n            storedUid,"));
});

test("new inbound email is persisted before MIME body or attachment downloads", () => {
  const newMessageFlow = syncFunctionSource.slice(
    syncFunctionSource.indexOf("const emailRecordId ="),
  );
  const insertIndex = newMessageFlow.indexOf('.from("email_messages")');
  const insertCallIndex = newMessageFlow.indexOf(".insert({", insertIndex);
  const bodyDownloadIndex = newMessageFlow.indexOf("const body = await fetchMessageBodyFromMailbox(");
  const attachmentDownloadIndex = newMessageFlow.indexOf("const attachmentMetadata = await storeEmailAttachments(");

  assert.notEqual(insertIndex, -1);
  assert.notEqual(insertCallIndex, -1);
  assert.notEqual(bodyDownloadIndex, -1);
  assert.notEqual(attachmentDownloadIndex, -1);
  assert.ok(insertCallIndex < bodyDownloadIndex);
  assert.ok(bodyDownloadIndex < attachmentDownloadIndex);

  const insertPayload = newMessageFlow.slice(insertCallIndex, bodyDownloadIndex);
  assert.ok(insertPayload.includes("text_body:"));
  assert.ok(insertPayload.includes("html_body: null"));
  assert.ok(insertPayload.includes("attachments: []"));
  assert.ok(insertPayload.includes("media_processed_at: null"));
});

test("scheduled ingestion does not block inbox persistence on optional media downloads", () => {
  const newMessageFlow = syncFunctionSource.slice(
    syncFunctionSource.indexOf("const emailRecordId ="),
  );
  const mediaGateIndex = newMessageFlow.indexOf("if (isAuthenticatedUser)");
  const attachmentDownloadIndex = newMessageFlow.indexOf("const attachmentMetadata = await storeEmailAttachments(");
  const communicationLogIndex = newMessageFlow.indexOf("communication_logs");

  assert.notEqual(mediaGateIndex, -1);
  assert.notEqual(attachmentDownloadIndex, -1);
  assert.notEqual(communicationLogIndex, -1);
  assert.ok(mediaGateIndex < attachmentDownloadIndex);
  assert.ok(attachmentDownloadIndex < communicationLogIndex);
});


test("scheduled inbox sync can hydrate one pending media record after metadata persistence", () => {
  const backfillStart = syncFunctionSource.indexOf("let existingMediaHydrated = 0;");
  const backfillBlock = syncFunctionSource.slice(backfillStart);
  assert.notEqual(backfillStart, -1);
  assert.ok(backfillBlock.includes("if (failedUid === null)"));
  assert.ok(!backfillBlock.includes("if (isAuthenticatedUser && failedUid === null)"));
  assert.ok(syncFunctionSource.includes("const EXISTING_MEDIA_BACKFILL_BATCH = 1;"));
  assert.ok(syncFunctionSource.includes("const IMAP_SCHEDULED_SOCKET_TIMEOUT_MS = 12000;"));
  assert.ok(syncFunctionSource.includes("const IMAP_MEDIA_SOCKET_TIMEOUT_MS = 30000;"));
});

test("failed full-source retrieval leaves inbound media pending for retry", () => {
  assert.ok(syncFunctionSource.includes('if (!source) throw new Error("The IMAP server did not return the full message source.")'));
  assert.ok(syncFunctionSource.includes("media_processed_at: null"));
  assert.ok(syncFunctionSource.includes('.is("media_processed_at", null)'));
  assert.ok(syncFunctionSource.includes("Unable to backfill existing inbound email media:"));
});


function mockInboxAuthClients({ userResult, adminResult, cronResult }) {
  const calls = [];
  const authClient = {
    auth: {
      async getUser(token) {
        calls.push(["getUser", token]);
        return userResult;
      },
      async getClaims(token) {
        calls.push(["getClaims", token]);
        const userId = userResult?.data?.user?.id;
        return userId
          ? { data: { claims: { sub: userId, aal: "aal2" } }, error: null }
          : { data: null, error: new Error("No user session") };
      },
    },
  };
  const serviceClient = {
    from(table) {
      calls.push(["from", table]);
      const query = {
        select(columns) {
          calls.push(["select", columns]);
          return query;
        },
        eq(column, value) {
          calls.push(["eq", column, value]);
          return query;
        },
        async maybeSingle() {
          calls.push(["maybeSingle"]);
          return adminResult;
        },
      };
      return query;
    },
    async rpc(name, args) {
      calls.push(["rpc", name, args]);
      return cronResult;
    },
  };
  return { authClient, serviceClient, calls };
}

test("inbox sync accepts only active owner and team_member accounts for dashboard requests", async () => {
  for (const role of ["owner", "team_member"]) {
    const clients = mockInboxAuthClients({
      userResult: { data: { user: { id: "admin-user-1" } }, error: null },
      adminResult: {
        data: { user_id: "admin-user-1", role, active: true },
        error: null,
      },
      cronResult: { data: false, error: null },
    });

    const result = await authorizeInboxSync({
      accessToken: "header.payload.signature-long-token-value",
      ...clients,
    });

    assert.deepEqual(result, {
      authorized: true,
      isAuthenticatedUser: true,
      userId: "admin-user-1",
    });
    assert.ok(clients.calls.some((call) =>
      call[0] === "eq" && call[1] === "user_id" && call[2] === "admin-user-1"
    ));
    assert.ok(clients.calls.some((call) =>
      call[0] === "eq" && call[1] === "active" && call[2] === true
    ));
    assert.ok(!clients.calls.some((call) => call[0] === "rpc"));
  }
});

test("inbox sync denies a valid non-admin user before trying the cron credential", async () => {
  const clients = mockInboxAuthClients({
    userResult: { data: { user: { id: "ordinary-user-1" } }, error: null },
    adminResult: { data: null, error: null },
    cronResult: { data: true, error: null },
  });

  const result = await authorizeInboxSync({
    accessToken: "header.payload.signature-long-token-value",
    ...clients,
  });

  assert.equal(result.authorized, false);
  assert.equal(result.status, 403);
  assert.equal(result.error, "An active Swayphics admin account is required.");
  assert.ok(!clients.calls.some((call) => call[0] === "rpc"));
});

test("inbox sync rejects inactive or unsupported admin roles", async () => {
  for (const admin of [
    { user_id: "admin-user-1", role: "owner", active: false },
    { user_id: "admin-user-1", role: "viewer", active: true },
    { user_id: "different-user", role: "owner", active: true },
  ]) {
    const clients = mockInboxAuthClients({
      userResult: { data: { user: { id: "admin-user-1" } }, error: null },
      adminResult: { data: admin, error: null },
      cronResult: { data: false, error: null },
    });

    const result = await authorizeInboxSync({
      accessToken: "header.payload.signature-long-token-value",
      ...clients,
    });
    assert.equal(result.authorized, false);
    assert.equal(result.status, 403);
  }
});

test("inbox sync preserves the Vault-backed scheduled token path", async () => {
  const clients = mockInboxAuthClients({
    userResult: { data: { user: null }, error: { message: "not a user JWT" } },
    adminResult: { data: null, error: null },
    cronResult: { data: true, error: null },
  });

  const result = await authorizeInboxSync({
    accessToken: "private-cron-token",
    ...clients,
  });

  assert.deepEqual(result, {
    authorized: true,
    isAuthenticatedUser: false,
    isScheduled: true,
  });
  assert.ok(!clients.calls.some((call) => call[0] === "from"));
  assert.ok(clients.calls.some((call) =>
    call[0] === "rpc" &&
    call[1] === "verify_swayphics_email_sync_cron_token" &&
    call[2].p_token === "private-cron-token"
  ));
});

test("inbox sync rejects an invalid scheduled token", async () => {
  const clients = mockInboxAuthClients({
    userResult: null,
    adminResult: { data: null, error: null },
    cronResult: { data: false, error: null },
  });

  const result = await authorizeInboxSync({
    accessToken: "private-cron-token",
    ...clients,
  });

  assert.equal(result.authorized, false);
  assert.equal(result.status, 401);
});

test("inbox sync propagates admin lookup failures rather than treating them as authorization success", async () => {
  const failure = new Error("admin lookup unavailable");
  const clients = mockInboxAuthClients({
    userResult: { data: { user: { id: "admin-user-1" } }, error: null },
    adminResult: { data: null, error: failure },
    cronResult: { data: false, error: null },
  });

  await assert.rejects(
    authorizeInboxSync({
      accessToken: "header.payload.signature-long-token-value",
      ...clients,
    }),
    /admin lookup unavailable/,
  );
});

test("inbox sync completes caller authorization before opening the IMAP connection", () => {
  const authorizationIndex = syncFunctionSource.indexOf(
    "const syncAuthorization = await authorizeInboxSync(",
  );
  const imapClientIndex = syncFunctionSource.indexOf("client = new ImapFlow(");
  const imapConnectIndex = syncFunctionSource.indexOf("await client.connect()");

  assert.notEqual(authorizationIndex, -1);
  assert.notEqual(imapClientIndex, -1);
  assert.notEqual(imapConnectIndex, -1);
  assert.ok(authorizationIndex < imapClientIndex);
  assert.ok(authorizationIndex < imapConnectIndex);
});
