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
  /** @type {Record<string, number>} */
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

const STRATEGIC_METRIC_KEYS = new Set(["total","open","overdue","count","inbound","outbound","linked_to_leads","linked_to_clients","reviewed_outcomes","reviewed_experiments","statuses","estimated_pipeline_value","value","estimated_cost","total","paid","outstanding","paid_value"]);
const STRATEGIC_STATUSES = new Set(["new","open","qualified","contacted","proposal","quoted","won","lost","converted","active","inactive","in_progress","completed","done","blocked","cancelled","paid","overdue","draft","sent","approved","rejected","pending"]);
function safeUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) ? value : "";
}
function safeWorkflowStatus(value) {
  const status = typeof value === "string" ? value.trim().toLowerCase().replace(/[ -]+/g, "_") : "";
  return STRATEGIC_STATUSES.has(status) ? status : "unknown";
}
function safeWorkflowNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
export function buildInnerMeSafeStrategicPayload(source) {
  const metrics = source && source.metrics && typeof source.metrics === "object" ? source.metrics : {};
  const safeMetrics = {};
  for (const [domain, values] of Object.entries(metrics)) {
    if (!["leads","clients","projects","tasks","quotes","invoices","payments","communications","intelligence"].includes(domain)) continue;
    if (!values || typeof values !== "object" || Array.isArray(values)) continue;
    const safe = {};
    for (const [key, value] of Object.entries(values)) {
      if (!STRATEGIC_METRIC_KEYS.has(key)) continue;
      if (key === "statuses") {
        if (!value || typeof value !== "object" || Array.isArray(value)) continue;
        const counts = {};
        for (const [label, count] of Object.entries(value)) {
          const status = safeWorkflowStatus(label);
          if (status !== "unknown" && Number.isSafeInteger(count) && count >= 0) counts[status] = (counts[status] || 0) + count;
        }
        safe.statuses = counts;
      } else if ((key === "total" || key === "open" || key === "overdue" || key === "count" || key === "inbound" || key === "outbound" || key.startsWith("linked_") || key.startsWith("reviewed_")) && Number.isSafeInteger(value) && value >= 0) {
        safe[key] = value;
      } else if (typeof value === "number" && Number.isFinite(value)) {
        safe[key] = value;
      }
    }
    safeMetrics[domain] = safe;
  }
  return { generated_at: safeDate(source?.generated_at), metrics: safeMetrics, detail_rows_included: false };
}
const EXECUTION_PLAN_COLLECTIONS = [
  { key: "leads", type: "lead", limit: 40, valueKeys: ["estimated_value"], dateKeys: ["next_follow_up", "created_at"] },
  { key: "followups", type: "follow_up", limit: 60, valueKeys: ["estimated_value", "amount"], dateKeys: ["next_follow_up", "due_date", "created_at"] },
  { key: "quotes", type: "quote", limit: 40, valueKeys: ["amount", "total"], dateKeys: ["valid_until", "created_at"] },
  { key: "invoices", type: "invoice", limit: 60, valueKeys: ["amount", "total"], dateKeys: ["due_date", "created_at"] },
  { key: "enquiries", type: "enquiry", limit: 40, valueKeys: [], dateKeys: ["created_at"] },
  { key: "communications", type: "communication", limit: 60, valueKeys: [], dateKeys: ["contacted_at", "created_at"] },
  { key: "email_messages", type: "email", limit: 60, valueKeys: [], dateKeys: ["received_at", "created_at"] },
  { key: "tasks", type: "task", limit: 50, valueKeys: [], dateKeys: ["due_date", "created_at"] },
  { key: "clients", type: "client", limit: 40, valueKeys: [], dateKeys: ["created_at"] },
  { key: "projects", type: "project", limit: 40, valueKeys: [], dateKeys: ["created_at"] },
  { key: "payments", type: "payment", limit: 40, valueKeys: ["amount", "paid_amount"], dateKeys: ["paid_at", "created_at"] },
  { key: "active_experiments", type: "experiment", limit: 20, valueKeys: [], dateKeys: ["started_at", "created_at"] },
  { key: "existing_decisions", type: "decision", limit: 20, valueKeys: [], dateKeys: ["created_at"] },
  { key: "existing_insights", type: "insight", limit: 20, valueKeys: [], dateKeys: ["created_at"] },
];

/**
 * Prepare the execution-plan workspace for an external model.
 * The provider receives only opaque per-request aliases plus controlled status,
 * numeric value, and date metadata. UUIDs remain in server-only lookup maps.
 */


/** Apply the execution-plan PII screening rules to model-bound or model-generated text. */
export function redactInnerMeProviderText(value, maxLength, sensitiveValues = []) {
  return redactExecutionPlanFreeText(value, sensitiveValues, maxLength);
}

/**
 * Screen free-text values in an already allowlisted provider context while
 * preserving database ID fields used for exact joins and evidence references.
 * This is best-effort minimisation, not comprehensive PII detection.
 */
export function redactInnerMeProviderContext(value, sensitiveValues = []) {
  function visit(current, key = "") {
    if (typeof current === "string") {
      if (/^(?:id|.+_id)$/i.test(key)) return current;
      return redactExecutionPlanFreeText(current, sensitiveValues, current.length);
    }
    if (Array.isArray(current)) {
      return current.map((item) => visit(item, key));
    }
    if (current && typeof current === "object") {
      const output = {};
      for (const [childKey, childValue] of Object.entries(current)) {
        output[childKey] = visit(childValue, childKey);
      }
      return output;
    }
    return current;
  }
  return visit(value);
}

/**
 * Decision intelligence uses the same request-local workspace aliases as
 * execution planning. Free text is minimised separately; server maps never
 * enter the provider prompt.
 */
export function buildInnerMeSafeDecisionIntelligencePayload(question, source, knowledgeMatches, sensitiveValues = []) {
  const workspaceProjection = buildInnerMeSafeExecutionPlanPayload(source, null);
  const workspace = workspaceProjection.workspace;
  const knowledge = [];
  /** @type {Record<string, string>} */
  const knowledgeRecordIdMap = {};
  /** @type {Record<string, string>} */
  const knowledgeSourceIdToAlias = {};

  if (Array.isArray(knowledgeMatches)) {
    for (const [index, item] of knowledgeMatches.slice(0, 10).entries()) {
      const sourceId = typeof item?.id === "string" ? item.id.trim() : "";
      if (!sourceId || sourceId.length > 100) continue;
      const alias = "knowledge_" + (index + 1);
      const similarityRaw = Number(item?.similarity);
      const similarity = Number.isFinite(similarityRaw)
        ? Math.max(0, Math.min(1, Number(similarityRaw.toFixed(3))))
        : 0;
      knowledge.push({
        id: alias,
        title: redactExecutionPlanFreeText(item?.title, sensitiveValues, 160),
        statement: redactExecutionPlanFreeText(item?.statement, sensitiveValues, 800),
        evidence_level: typeof item?.evidence_level === "string" ? item.evidence_level.slice(0, 40) : "",
        constraints: redactExecutionPlanFreeText(item?.constraints, sensitiveValues, 400),
        similarity,
      });
      knowledgeRecordIdMap[alias] = sourceId;
      knowledgeSourceIdToAlias[sourceId] = alias;
    }
  }

  return {
    question: redactExecutionPlanFreeText(question, sensitiveValues, 1600),
    workspace,
    knowledge,
    recordIdMap: workspaceProjection.recordIdMap,
    sourceRefToAlias: workspaceProjection.sourceRefToAlias,
    knowledgeRecordIdMap,
    knowledgeSourceIdToAlias,
  };
}

function redactExecutionPlanFreeText(value, sensitiveValues, maxLength) {
  let output = typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, maxLength)
    : "";

  // Remove known identifiers found in the server-side workspace before text
  // derived from an approved decision is sent to the provider.
  const knownValues = Array.isArray(sensitiveValues)
    ? sensitiveValues.filter((item) => typeof item === "string" && item.trim().length >= 3 && item.trim().length <= 160)
      .map((item) => item.trim())
      .sort((a, b) => b.length - a.length)
    : [];
  for (const item of knownValues) {
    const escaped = Array.from(item, (character) =>
      "\\^$.*+?()[]{}|".includes(character) ? "\\" + character : character
    ).join("");
    const pattern = new RegExp("(^|[^A-Za-z0-9])" + escaped + "(?=$|[^A-Za-z0-9])", "gi");
    output = output.replace(pattern, "$1[workspace reference omitted]");
  }

  return output
    .replace(/https?:\/\/[^\s<>"']+/gi, "[URL omitted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email omitted]")
    .replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, "[record reference omitted]")
    .replace(/(?:\+?\d[\d().\s-]{7,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 9 && digits.length <= 15 ? "[phone omitted]" : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Retain the approved decision's planning intent while removing direct
 * identifiers known from the loaded workspace and common contact patterns.
 * This is minimisation, not comprehensive PII detection.
 */
export function buildInnerMeSafeExecutionPlanDecisionPayload(decision, evidence, sensitiveValues = []) {
  const cleanEnum = (value, allowed, fallback) => {
    const candidate = typeof value === "string" ? value.trim().toLowerCase() : "";
    return allowed.has(candidate) ? candidate : fallback;
  };
  const priority = Number(decision?.priority);
  return {
    id: "decision_active",
    title: redactExecutionPlanFreeText(decision?.title, sensitiveValues, 160),
    decision: redactExecutionPlanFreeText(decision?.decision, sensitiveValues, 700),
    evidence: Array.isArray(evidence) ? evidence.slice(0, 8).map((item) => ({
      source: item?.source === "knowledge" ? "knowledge" : "workspace",
      type: typeof item?.type === "string" ? item.type : "",
      id: typeof item?.id === "string" ? item.id : "",
    })).filter((item) => item.type && /^(?:decision_active|(?:lead|follow_up|quote|invoice|enquiry|communication|email|task|client|project|payment|experiment|decision|insight|knowledge)_\d+)$/.test(item.id)) : [],
    expected_impact: redactExecutionPlanFreeText(decision?.expected_impact, sensitiveValues, 400),
    effort: cleanEnum(decision?.effort, new Set(["low", "medium", "high"]), "medium"),
    urgency: cleanEnum(decision?.urgency, new Set(["critical", "high", "normal", "low"]), "normal"),
    confidence: cleanEnum(decision?.confidence, new Set(["high", "medium", "low"]), "medium"),
    priority: Number.isSafeInteger(priority) ? Math.max(1, Math.min(100, priority)) : 50,
    status: "active",
  };
}

/**
 * Knowledge text can contain arbitrary source material. Send aliases and
 * bounded similarity metadata only; retain authoritative IDs in server maps.
 */
export function buildInnerMeSafeExecutionPlanKnowledgePayload(matches) {
  const knowledge = [];
  /** @type {Record<string, string>} */
  const recordIdMap = {};
  /** @type {Record<string, string>} */
  const sourceIdToAlias = {};
  if (!Array.isArray(matches)) return { knowledge, recordIdMap, sourceIdToAlias };

  for (const [index, item] of matches.slice(0, 10).entries()) {
    const sourceId = typeof item?.id === "string" ? item.id.trim() : "";
    if (!sourceId || sourceId.length > 100) continue;
    const alias = "knowledge_" + (index + 1);
    const rawSimilarity = Number(item?.similarity);
    const similarity = Number.isFinite(rawSimilarity)
      ? Math.max(0, Math.min(1, Number(rawSimilarity.toFixed(3))))
      : 0;
    knowledge.push({ id: alias, similarity });
    recordIdMap[alias] = sourceId;
    sourceIdToAlias[sourceId] = alias;
  }

  return { knowledge, recordIdMap, sourceIdToAlias };
}

export function buildInnerMeSafeExecutionPlanPayload(source, activeDecisionId) {
  const input = source && typeof source === "object" ? source : {};
  /** @type {Record<string, Array<{id: string, status: string, value: number | null, date: string}>>} */
  const workspace = {};
  /** @type {Record<string, string>} */
  const recordIdMap = {};
  /** @type {Record<string, string>} */
  const sourceRefToAlias = {};

  for (const collection of EXECUTION_PLAN_COLLECTIONS) {
    const rows = Array.isArray(input[collection.key]) ? input[collection.key] : [];
    const safeRows = [];
    let aliasIndex = 0;

    for (const row of rows.slice(0, collection.limit)) {
      const id = safeUuid(row?.id);
      if (!id) continue;

      aliasIndex += 1;
      const alias = collection.type + "_" + aliasIndex;
      const value = collection.valueKeys
        .map((key) => safeWorkflowNumber(row?.[key]))
        .find((candidate) => candidate !== null) ?? null;
      const date = collection.dateKeys
        .map((key) => safeDate(row?.[key]))
        .find(Boolean) ?? "";

      safeRows.push({
        id: alias,
        status: safeWorkflowStatus(row?.status),
        value,
        date,
      });
      recordIdMap[collection.type + ":" + alias] = id;
      sourceRefToAlias[collection.type + ":" + id] = alias;
    }

    workspace[collection.key] = safeRows;
  }

  const decisionId = safeUuid(activeDecisionId);
  if (decisionId) {
    recordIdMap["decision:decision_active"] = decisionId;
    sourceRefToAlias["decision:" + decisionId] = "decision_active";
  }

  return { workspace, recordIdMap, sourceRefToAlias };
}

export function buildInnerMeSafeActionPlanningPayload(source) {
  const plan = source?.plan && typeof source.plan === "object" ? source.plan : {};
  const rows = (value, limit) => Array.isArray(value) ? value.slice(0, limit) : [];
  /** @type {Record<string, string>} */
  const recordIdMap = {};
  /** @type {Record<string, string>} */
  const sourceRefToAlias = {};

  const registerAlias = (type, rawId, alias) => {
    const id = safeUuid(rawId);
    if (!id) return "";
    recordIdMap[type + ":" + alias] = id;
    sourceRefToAlias[type + ":" + id] = alias;
    return alias;
  };

  const planAlias = registerAlias("plan", plan.id, "plan_active");
  const decisionAlias = registerAlias("decision", plan.decision_id, "decision_active");

  const collectionSpecs = [
    { key: "leads", type: "lead", limit: 40 },
    { key: "clients", type: "client", limit: 40 },
    { key: "projects", type: "project", limit: 40 },
    { key: "tasks", type: "task", limit: 50 },
    { key: "followups", type: "follow_up", limit: 60 },
    { key: "quotes", type: "quote", limit: 40 },
    { key: "invoices", type: "invoice", limit: 60 },
    { key: "enquiries", type: "enquiry", limit: 40 },
  ];
  /** @type {Record<string, Array<{id: string, status: string, value: number | null, due_date: string}>>} */
  const workspace = {};

  for (const spec of collectionSpecs) {
    const safeRows = [];
    let aliasIndex = 0;
    for (const row of rows(source?.workspace?.[spec.key], spec.limit)) {
      const sourceId = safeUuid(row?.id);
      if (!sourceId) continue;
      aliasIndex += 1;
      const alias = spec.type + "_" + aliasIndex;
      registerAlias(spec.type, sourceId, alias);
      safeRows.push({
        id: alias,
        status: safeWorkflowStatus(row?.status),
        value: safeWorkflowNumber(row?.value ?? row?.estimated_value ?? row?.amount),
        due_date: safeDate(row?.due_date ?? row?.next_follow_up),
      });
    }
    workspace[spec.key] = safeRows;
  }

  const steps = [];
  for (const step of rows(source?.steps, 12)) {
    const sourceId = safeUuid(step?.id);
    if (!sourceId) continue;
    const alias = "step_" + (steps.length + 1);
    registerAlias("step", sourceId, alias);
    const linkedTaskId = safeUuid(step?.linked_task_id);
    steps.push({
      id: alias,
      step_order: Number.isSafeInteger(step?.step_order) ? step.step_order : null,
      due_offset_days: Number.isSafeInteger(step?.due_offset_days) ? Math.max(0, Math.min(365, step.due_offset_days)) : null,
      risk_level: ["low","medium","high","critical"].includes(String(step?.risk_level)) ? step.risk_level : "",
      status: safeWorkflowStatus(step?.status),
      linked_task_id: linkedTaskId ? (sourceRefToAlias["task:" + linkedTaskId] || null) : null,
    });
  }

  const knowledge = [];
  for (const item of rows(source?.knowledge, 10)) {
    const sourceId = safeUuid(item?.id);
    if (!sourceId) continue;
    const alias = "knowledge_" + (knowledge.length + 1);
    registerAlias("knowledge", sourceId, alias);
    knowledge.push({
      id: alias,
      evidence_level: typeof item?.evidence_level === "string" ? item.evidence_level.slice(0, 40) : "",
    });
  }

  return {
    plan: {
      id: planAlias,
      decision_id: decisionAlias,
      duration_days: Number.isSafeInteger(plan.duration_days) ? Math.max(0, Math.min(365, plan.duration_days)) : null,
      effort: ["low","medium","high"].includes(String(plan.effort)) ? plan.effort : "",
      urgency: ["low","normal","high","critical"].includes(String(plan.urgency)) ? plan.urgency : "",
      confidence: ["low","medium","high"].includes(String(plan.confidence)) ? plan.confidence : "",
      risk: ["low","medium","high","critical"].includes(String(plan.risk)) ? plan.risk : "",
      status: safeWorkflowStatus(plan.status),
    },
    steps,
    workspace,
    knowledge,
    // Server-only maps. Never serialize these into a provider prompt.
    recordIdMap,
    sourceRefToAlias,
  };
}

// Free-text learning inputs are held from external providers until separately reviewed.
export const INNERME_FREE_TEXT_LEARNING_PROVIDER_ENABLED = false;

// Attribution duplicates user prompts and generated answers; keep this secondary provider call off pending review.
export const INNERME_KNOWLEDGE_ATTRIBUTION_PROVIDER_ENABLED = false;


const PUBLIC_DIAGNOSTIC_TOPICS = new Set([
  "business_foundation", "online_presence", "website", "branding", "enquiries",
  "booking", "customer_response", "reviews", "digital_identity",
]);

/** Keep only controlled topic labels; never duplicate transcript text in the diagnostic ledger. */
export function buildInnerMeSafePublicDiagnosticContext(topics) {
  const safeTopics = Array.isArray(topics)
    ? Array.from(new Set(topics.filter((topic) => PUBLIC_DIAGNOSTIC_TOPICS.has(topic))))
    : [];
  return { covered_topics: safeTopics };
}


/**
 * Minimise proposal drafting input. A contact name is not required to draft
 * proposal substance; assessment text remains free-form but is bounded.
 */
function redactInnerMeProposalText(value, max, sensitiveValues) {
  let output = typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";

  // Redact the selected lead's known direct identifiers without exposing them
  // to the model. Longer values are replaced first to avoid partial matches.
  const knownValues = Array.isArray(sensitiveValues)
    ? sensitiveValues.filter((item) => typeof item === "string" && item.trim().length >= 3 && item.trim().length <= 160)
      .map((item) => item.trim())
      .sort((a, b) => b.length - a.length)
    : [];
  for (const item of knownValues) {
    const escaped = Array.from(item, (character) =>
      "\\^$.*+?()[]{}|".includes(character) ? "\\" + character : character
    ).join("");
    const pattern = new RegExp("(^|[^A-Za-z0-9])" + escaped + "(?=$|[^A-Za-z0-9])", "gi");
    output = output.replace(pattern, "$1[contact detail omitted]");
  }

  return output
    .replace(/https?:\/\/[^\s<>"']+/gi, "[source URL omitted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email omitted]")
    .replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, "[record reference omitted]")
    .replace(/(?:\+?\d[\d().\s-]{7,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 9 && digits.length <= 15 ? "[phone omitted]" : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Retain proposal-relevant business context, but redact known direct contact
 * values and common direct-identifier patterns from every free-text field.
 * This is minimisation, not comprehensive PII detection.
 */
export function buildInnerMeSafeProposalPayload(lead, assessment, sensitiveValues = []) {
  const text = (value, max) => redactInnerMeProposalText(value, max, sensitiveValues);
  const amount = Number(lead?.estimated_value);
  return {
    lead: {
      business_name: text(lead?.business_name, 160),
      service_interest: text(lead?.service_interest, 120),
      estimated_value: Number.isFinite(amount) ? amount : 0,
    },
    assessment: {
      business_assessment: text(assessment?.business_assessment, 1200),
      research_findings: text(assessment?.research_findings, 1200),
      swayphics_solution: text(assessment?.swayphics_solution, 1200),
      recommended_services: text(assessment?.recommended_services, 800),
      // URLs are omitted: source details and query strings can contain identifiers.
      research_sources: text(
        Array.isArray(assessment?.research_sources)
          ? assessment.research_sources.join("; ")
          : assessment?.research_sources,
        800,
      ),
    },
  };
}


/**
 * Bound public visitor transcript content before any provider request.
 * The current visitor message is sent separately and is not part of this list.
 */
export function compactInnerMePublicChatHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .map((item) => {
      const role = item?.role === "assistant" || item?.role === "user"
        ? item.role
        : "";
      const content = typeof item?.content === "string"
        ? item.content.replace(/\s+/g, " ").trim().slice(0, 600)
        : "";
      return role && content ? { role, content } : null;
    })
    .filter((item) => item !== null)
    .slice(-4);
}

/**
 * Minimise public visitor input before it is sent to an external provider.
 * This route has no authenticated workspace from which to resolve names, so
 * it screens common direct-identifier patterns only.
 */
export function buildInnerMeSafePublicChatPayload(message, history) {
  const safeHistory = compactInnerMePublicChatHistory(history).map((item) => ({
    role: item.role,
    content: redactInnerMeProviderText(item.content, 600),
  }));
  return {
    message: redactInnerMeProviderText(message, 1400),
    history: safeHistory,
  };
}

/**
 * Bound administrator-maintained benchmark cases and retrieved knowledge before
 * external-model use. This is size minimisation, not PII detection or sanitisation.
 */
export function buildInnerMeSafeBenchmarkPayload(item, evidence) {
  const text = (value, max) => typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";
  const list = (value) => Array.isArray(value)
    ? value.slice(0, 12).map((entry) => text(entry, 160)).filter(Boolean)
    : [];
  const safeCase = {
    title: text(item?.title, 160),
    category: text(item?.category, 80),
    prompt: text(item?.prompt, 1200),
    expected_behavior: text(item?.expected_behavior, 1200),
    required_signals: list(item?.required_signals),
    forbidden_signals: list(item?.forbidden_signals),
    rubric: text(item?.rubric, 1200),
    severity: ["critical", "high", "standard", "low"].includes(String(item?.severity)) ? item.severity : "standard",
  };
  const safeEvidence = Array.isArray(evidence)
    ? evidence.slice(0, 12).map((match) => ({
      id: text(match?.id, 80),
      title: text(match?.title, 160),
      statement: text(match?.statement, 900),
      application: text(match?.application, 700),
      constraints: text(match?.constraints, 450),
      do_not_use_when: text(match?.do_not_use_when, 450),
      evidence_level: text(match?.evidence_level, 40),
      confidence: text(match?.confidence, 40),
      jurisdiction: text(match?.jurisdiction, 80),
      similarity: typeof match?.similarity === "number" && Number.isFinite(match.similarity) ? Number(match.similarity.toFixed(3)) : 0,
      source_name: text(match?.source_name, 140),
      source_publisher: text(match?.source_publisher, 120),
      source_url: text(match?.source_url, 500),
    }))
    : [];
  return { case: safeCase, evidence: safeEvidence };
}
