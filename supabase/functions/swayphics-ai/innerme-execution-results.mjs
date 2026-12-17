/**
 * Build a safe, explicit execution result for a confirmed email dispatch.
 * Missing ledger confirmations are surfaced for reconciliation; the email is
 * never retried automatically and raw database errors are never copied here.
 */
export function buildInnerMeEmailActionResult(sendData, target = {}) {
  const communicationLogged = sendData?.communication_logged === true;
  const emailMessageLogged = sendData?.email_message_logged === true;
  const activityLogged = sendData?.activity_logged === true;
  const missingRecords = [];
  if (!communicationLogged) missingRecords.push("communication_logs");
  if (!emailMessageLogged) missingRecords.push("email_messages");
  if (!activityLogged) missingRecords.push("activity_log");

  return {
    kind: "email_sent",
    email_id: typeof sendData?.email_id === "string" ? sendData.email_id : null,
    recipient: typeof target.recipient === "string" ? target.recipient : "",
    contact_type: target.contact_type === "lead" || target.contact_type === "client"
      ? target.contact_type
      : null,
    contact_id: typeof target.contact_id === "string" ? target.contact_id : null,
    audit: {
      status: missingRecords.length ? "incomplete" : "complete",
      communication_logged: communicationLogged,
      email_message_logged: emailMessageLogged,
      activity_logged: activityLogged,
      missing_records: missingRecords,
    },
  };
}
