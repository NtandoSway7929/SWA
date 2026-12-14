const BRIEFING_METRIC_KEYS = new Set([
  "open_pipeline_value_zar",
  "active_leads",
  "overdue_followups",
  "due_today",
  "overdue_invoices",
  "new_enquiries",
  "quotes_awaiting_response",
]);

const REVENUE_METRIC_KEYS = new Set([
  "open_pipeline_value_zar",
  "quotes_awaiting_value_zar",
  "cash_outstanding_value_zar",
  "overdue_followup_pipeline_value_zar",
]);

const REVENUE_COUNT_KEYS = new Set([
  "open_pipeline_leads",
  "quotes_awaiting_response",
  "overdue_invoices",
  "leads_with_overdue_followup",
]);

function pickNumericFields(source, allowed) {
  const output = {};
  if (!source || typeof source !== "object" || Array.isArray(source)) return output;
  for (const key of allowed) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) output[key] = value;
  }
  return output;
}

function safeDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+Z?)?$/.test(value)
    ? value.slice(0, 40)
    : "";
}

/**
 * Allowlist the final daily-briefing evidence sent to an external model.
 * Free-text titles/details and record-level opportunity data are deliberately omitted.
 */
export function buildInnerMeSafeBriefingPayload(source) {
  const input = source && typeof source === "object" ? source : {};
  const revenue = input.revenue_intelligence && typeof input.revenue_intelligence === "object"
    ? input.revenue_intelligence
    : {};
  return {
    metrics: pickNumericFields(input.metrics, BRIEFING_METRIC_KEYS),
    priority_categories: Array.isArray(input.priorities)
      ? input.priorities.slice(0, 8)
        .map((item) => typeof item?.category === "string" ? item.category.slice(0, 60) : "")
        .filter(Boolean)
      : [],
    revenue_intelligence: {
      metrics: pickNumericFields(revenue.metrics, REVENUE_METRIC_KEYS),
      counts: pickNumericFields(revenue.counts, REVENUE_COUNT_KEYS),
      generated_date_johannesburg: safeDate(revenue.generated_date_johannesburg),
      read_only: revenue.read_only === true,
    },
    date: safeDate(input.date),
  };
}

/**
 * Allowlist the final follow-up drafting evidence sent to an external model.
 * Direct contact identifiers and free-text communication/email content are excluded.
 */
export function buildInnerMeSafeFollowupDraftPayload(source) {
  const input = source && typeof source === "object" ? source : {};
  const record = input.record && typeof input.record === "object" ? input.record : {};
  const cleanEnum = (value, max = 80) =>
    typeof value === "string" ? value.replace(/[\r\n\t]+/g, " ").trim().slice(0, max) : "";
  const finiteNumber = (value) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    channel: input.channel === "Email" ? "Email" : "WhatsApp",
    record_type: cleanEnum(input.record_type, 40),
    record: {
      service_interest: cleanEnum(record.service_interest, 120),
      status: cleanEnum(record.status, 60),
      estimated_value: finiteNumber(record.estimated_value),
      next_follow_up: safeDate(record.next_follow_up),
    },
    recent_communications: Array.isArray(input.recent_communications)
      ? input.recent_communications.slice(-8).map((item) => ({
        channel: cleanEnum(item?.channel, 40),
        direction: cleanEnum(item?.direction, 20),
        contacted_at: safeDate(item?.contacted_at),
      }))
      : [],
    recent_emails: Array.isArray(input.recent_emails)
      ? input.recent_emails.slice(-8).map((item) => ({
        direction: cleanEnum(item?.direction, 20),
        received_at: safeDate(item?.received_at),
      }))
      : [],
    related_quotes: Array.isArray(input.related_quotes)
      ? input.related_quotes.slice(-6).map((item) => ({
        status: cleanEnum(item?.status, 40),
        amount: finiteNumber(item?.amount),
        valid_until: safeDate(item?.valid_until),
      }))
      : [],
  };
}
