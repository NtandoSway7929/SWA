import { buildInnerMeEmailActionResult, compareApprovedEmailRecipient } from "./innerme-execution-results.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("email action result distinguishes complete audit logging", () => {
  const result = buildInnerMeEmailActionResult({
    success: true,
    email_id: "resend_123",
    communication_logged: true,
    email_message_logged: true,
    activity_logged: true,
  }, {
    recipient: "approved@example.test",
    contact_type: "lead",
    contact_id: "123e4567-e89b-42d3-a456-426614174000",
  });

  assert(result.kind === "email_sent", "confirmed email dispatch must remain a sent result");
  assert(result.audit.status === "complete", "all expected audit writes should be complete");
  assert(result.audit.missing_records.length === 0, "complete audit should have no missing records");
  assert(result.recipient === "approved@example.test", "approved recipient should be retained");
});

Deno.test("email action result marks missing records and excludes raw database errors", () => {
  const result = buildInnerMeEmailActionResult({
    success: true,
    email_id: "resend_456",
    communication_logged: false,
    email_message_logged: true,
    activity_logged: false,
    communication_log_error: "SENTINEL_DATABASE_ERROR",
    internal_error: "SENTINEL_PRIVATE_DETAIL",
  }, {
    recipient: "approved@example.test",
    contact_type: "client",
    contact_id: "223e4567-e89b-42d3-a456-426614174000",
  });

  const serialized = JSON.stringify(result);
  assert(result.kind === "email_sent", "incomplete logging must not be misreported as an unsent email");
  assert(result.audit.status === "incomplete", "missing audit records must be explicit");
  assert(result.audit.missing_records.includes("communication_logs"), "communication log gap must be listed");
  assert(result.audit.missing_records.includes("activity_log"), "activity log gap must be listed");
  assert(!serialized.includes("SENTINEL_DATABASE_ERROR"), "raw database errors must not be propagated");
  assert(!serialized.includes("SENTINEL_PRIVATE_DETAIL"), "private diagnostics must not be propagated");
});

Deno.test("missing email audit flags fail closed", () => {
  const result = buildInnerMeEmailActionResult({ success: true }, {});
  assert(result.audit.status === "incomplete", "missing confirmation flags must be treated as incomplete");
  assert(result.audit.missing_records.length === 3, "all unconfirmed audit writes must be listed");
});

Deno.test("approved email recipient accepts only the exact reviewed address", () => {
  const unchanged = compareApprovedEmailRecipient(
    "Client@Example.test ",
    "client@example.test",
  );
  assert(unchanged.ok === true, "case and surrounding whitespace should normalize");
  assert(unchanged.recipient_email === "client@example.test", "the approved normalized address should be returned");

  const changed = compareApprovedEmailRecipient(
    "approved@example.test",
    "different@example.test",
  );
  assert(changed.ok === false && changed.reason === "recipient_changed", "changed recipient must be rejected");

  const missing = compareApprovedEmailRecipient(
    "",
    "approved@example.test",
  );
  assert(missing.ok === false && missing.reason === "missing_approval_snapshot", "missing recipient snapshot must fail closed");

  const removed = compareApprovedEmailRecipient(
    "approved@example.test",
    "",
  );
  assert(removed.ok === false && removed.reason === "recipient_changed", "removed contact email must be rejected");
});
