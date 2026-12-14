import {
  buildInnerMeSafeBriefingPayload,
  buildInnerMeSafeFollowupDraftPayload,
} from "./innerme-provider-payloads.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("daily briefing provider payload excludes record-identifying free text", () => {
  const source = {
    metrics: {
      open_pipeline_value_zar: 12500,
      active_leads: 4,
      unexpected_name: "SENTINEL_BRIEFING_NAME",
      contact_email: "briefing-person@example.test",
    },
    priorities: [{
      category: "OVERDUE FOLLOW-UP",
      title: "SENTINEL_BRIEFING_TITLE",
      detail: "SENTINEL_BRIEFING_DETAIL",
    }],
    revenue_intelligence: {
      metrics: { open_pipeline_value_zar: 12500, private_note: "SENTINEL_REVENUE_NOTE" },
      counts: { open_pipeline_leads: 4, extra: 99 },
      focus: { title: "SENTINEL_FOCUS_NAME", detail: "SENTINEL_FOCUS_DETAIL" },
      top_opportunities: [{ business_name: "SENTINEL_OPPORTUNITY_NAME" }],
      generated_date_johannesburg: "2026-12-14",
      read_only: true,
    },
    date: "2026-12-14",
    arbitrary: "SENTINEL_ROOT",
  };

  const payload = buildInnerMeSafeBriefingPayload(source);
  const serialized = JSON.stringify(payload);
  for (const sentinel of [
    "SENTINEL_BRIEFING_NAME",
    "briefing-person@example.test",
    "SENTINEL_BRIEFING_TITLE",
    "SENTINEL_BRIEFING_DETAIL",
    "SENTINEL_REVENUE_NOTE",
    "SENTINEL_FOCUS_NAME",
    "SENTINEL_FOCUS_DETAIL",
    "SENTINEL_OPPORTUNITY_NAME",
    "SENTINEL_ROOT",
  ]) {
    assert(!serialized.includes(sentinel), "briefing payload leaked " + sentinel);
  }
  assert(payload.metrics.open_pipeline_value_zar === 12500, "approved aggregate metric must remain");
  assert(payload.priority_categories[0] === "OVERDUE FOLLOW-UP", "priority category must remain");
  assert(payload.revenue_intelligence.counts.open_pipeline_leads === 4, "approved count must remain");
  assert(payload.date === "2026-12-14", "valid business date must remain");
});

Deno.test("follow-up draft provider payload excludes direct identifiers and free-text bodies", () => {
  const source = {
    channel: "Email",
    record_type: "lead",
    record: {
      business_name: "SENTINEL_BUSINESS_NAME",
      contact_name: "SENTINEL_CONTACT_NAME",
      email: "person@example.test",
      phone: "+27123456789",
      service_interest: "Website design",
      status: "contacted",
      estimated_value: 4500,
      next_follow_up: "2026-12-16",
      private_note: "SENTINEL_RECORD_NOTE",
    },
    recent_communications: [{
      channel: "WhatsApp",
      direction: "outbound",
      subject: "SENTINEL_COMM_SUBJECT",
      message: "SENTINEL_COMM_BODY",
      contacted_at: "2026-12-13T10:00:00Z",
      contact_email: "comm@example.test",
    }],
    recent_emails: [{
      direction: "inbound",
      subject: "SENTINEL_EMAIL_SUBJECT",
      text_body: "SENTINEL_EMAIL_BODY",
      received_at: "2026-12-13T11:00:00Z",
      from_email: "sender@example.test",
    }],
    related_quotes: [{
      quote_number: "SENTINEL_QUOTE_NUMBER",
      status: "sent",
      amount: 4500,
      valid_until: "2026-12-20",
      customer_email: "quote@example.test",
    }],
  };

  const payload = buildInnerMeSafeFollowupDraftPayload(source);
  const serialized = JSON.stringify(payload);
  for (const sentinel of [
    "SENTINEL_BUSINESS_NAME",
    "SENTINEL_CONTACT_NAME",
    "person@example.test",
    "+27123456789",
    "SENTINEL_RECORD_NOTE",
    "SENTINEL_COMM_SUBJECT",
    "SENTINEL_COMM_BODY",
    "comm@example.test",
    "SENTINEL_EMAIL_SUBJECT",
    "SENTINEL_EMAIL_BODY",
    "sender@example.test",
    "SENTINEL_QUOTE_NUMBER",
    "quote@example.test",
  ]) {
    assert(!serialized.includes(sentinel), "follow-up payload leaked " + sentinel);
  }
  assert(payload.record.service_interest === "Website design", "service interest must remain");
  assert(payload.record.status === "contacted", "record status must remain");
  assert(payload.record.estimated_value === 4500, "estimated value must remain");
  assert(payload.recent_communications[0].channel === "WhatsApp", "communication metadata must remain");
  assert(payload.recent_emails[0].direction === "inbound", "email direction metadata must remain");
  assert(payload.related_quotes[0].amount === 4500, "related quote amount must remain");
});

Deno.test("task-specific provider payloads reject malformed dates and non-finite numeric values", () => {
  const briefing = buildInnerMeSafeBriefingPayload({
    date: "not-a-date",
    metrics: { active_leads: Number.NaN, overdue_invoices: 2 },
  });
  const draft = buildInnerMeSafeFollowupDraftPayload({
    record: { estimated_value: Number.POSITIVE_INFINITY, next_follow_up: "tomorrow" },
  });
  assert(briefing.date === "", "invalid briefing date must be omitted");
  assert(briefing.metrics.active_leads === undefined, "non-finite aggregate must be omitted");
  assert(briefing.metrics.overdue_invoices === 2, "valid aggregate must remain");
  assert(draft.record.estimated_value === 0, "non-finite amount must not be serialised");
  assert(draft.record.next_follow_up === "", "invalid follow-up date must be omitted");
});
