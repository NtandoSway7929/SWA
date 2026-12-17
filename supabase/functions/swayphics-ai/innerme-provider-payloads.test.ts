import {
  buildInnerMeSafeBriefingPayload,
  buildInnerMeSafeFollowupDraftPayload,
  buildInnerMeSafeStrategicPayload,
  buildInnerMeSafeActionPlanningPayload,
  buildInnerMeSafeExecutionPlanPayload,
  buildInnerMeSafeExecutionPlanDecisionPayload,
  buildInnerMeSafeExecutionPlanKnowledgePayload,
  buildInnerMeSafeDecisionIntelligencePayload,
  redactInnerMeProviderText,
  redactInnerMeProviderContext,
  buildInnerMeSafePublicDiagnosticContext,
  buildInnerMeSafeProposalPayload,
  buildInnerMeSafeBenchmarkPayload,
  compactInnerMePublicChatHistory,
  buildInnerMeSafePublicChatPayload,
  INNERME_FREE_TEXT_LEARNING_PROVIDER_ENABLED,
  INNERME_KNOWLEDGE_ATTRIBUTION_PROVIDER_ENABLED,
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
      service_interest: "SENTINEL_SERVICE_INTEREST",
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
    "SENTINEL_SERVICE_INTEREST",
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

Deno.test("strategic intelligence payload is aggregate-only", () => {
  const source = {
    generated_at: "2026-12-14T10:00:00Z",
    metrics: { leads: { total: 3, open: 2, estimated_pipeline_value: 9000, statuses: { open: 2, SENTINEL_STATUS: 1 } } },
    leads: [{ id: "SENTINEL_ID", business_name: "SENTINEL_BUSINESS", contact_name: "SENTINEL_PERSON", notes: "SENTINEL_NOTE" }],
  };
  const serialized = JSON.stringify(buildInnerMeSafeStrategicPayload(source));
  for (const value of ["SENTINEL_ID", "SENTINEL_BUSINESS", "SENTINEL_PERSON", "SENTINEL_NOTE", "SENTINEL_STATUS"]) {
    assert(!serialized.includes(value), "strategic payload leaked " + value);
  }
  assert(serialized.includes('"total":3'), "aggregate count must remain");
  assert(serialized.includes('"estimated_pipeline_value":9000'), "aggregate value must remain");
  assert(serialized.includes('"statuses":{"open":2}'), "approved status counts must remain while custom labels are removed");
});

Deno.test("action-planning provider payload uses opaque aliases and keeps identifier maps server-side", () => {
  const planId = "123e4567-e89b-42d3-a456-426614174000";
  const decisionId = "223e4567-e89b-42d3-a456-426614174000";
  const stepId = "323e4567-e89b-42d3-a456-426614174000";
  const taskId = "423e4567-e89b-42d3-a456-426614174000";
  const leadId = "523e4567-e89b-42d3-a456-426614174000";
  const clientId = "623e4567-e89b-42d3-a456-426614174000";
  const projectId = "723e4567-e89b-42d3-a456-426614174000";
  const followupId = "823e4567-e89b-42d3-a456-426614174000";
  const quoteId = "923e4567-e89b-42d3-a456-426614174000";
  const invoiceId = "a23e4567-e89b-42d3-a456-426614174000";
  const enquiryId = "b23e4567-e89b-42d3-a456-426614174000";
  const knowledgeId = "c23e4567-e89b-42d3-a456-426614174000";
  const source = {
    plan: { id: planId, decision_id: decisionId, title: "SENTINEL_PLAN_TITLE", rationale: "SENTINEL_RATIONALE", objective: "SENTINEL_OBJECTIVE", status: "approved", effort: "medium", urgency: "high", confidence: "medium", duration_days: 14 },
    steps: [{ id: stepId, step_order: 1, title: "SENTINEL_STEP_TITLE", action: "SENTINEL_STEP_ACTION", notes: "SENTINEL_STEP_NOTES", status: "in_progress", due_offset_days: 2, linked_task_id: taskId }],
    workspace: {
      leads: [{ id: leadId, business_name: "SENTINEL_BUSINESS", contact_name: "SENTINEL_CONTACT", email: "sentinel@example.test", phone: "+27123456789", status: "open", notes: "SENTINEL_WORKSPACE_NOTE", estimated_value: 5000 }],
      clients: [{ id: clientId, status: "active" }],
      projects: [{ id: projectId, status: "open" }, { id: "not-a-uuid", status: "invalid" }],
      tasks: [{ id: taskId, status: "in_progress" }],
      followups: [{ id: followupId, status: "pending" }],
      quotes: [{ id: quoteId, status: "sent" }],
      invoices: [{ id: invoiceId, status: "overdue" }],
      enquiries: [{ id: enquiryId, status: "new" }],
    },
    knowledge: [{ id: knowledgeId, evidence_level: "verified", title: "SENTINEL_KNOWLEDGE_TITLE" }],
  };
  const result = buildInnerMeSafeActionPlanningPayload(source);
  const providerPayload = {
    plan: result.plan,
    steps: result.steps,
    workspace: result.workspace,
    knowledge: result.knowledge,
  };
  const serialized = JSON.stringify(providerPayload);

  for (const value of [
    planId, decisionId, stepId, taskId, leadId, clientId, projectId,
    followupId, quoteId, invoiceId, enquiryId, knowledgeId,
    "SENTINEL_PLAN_TITLE", "SENTINEL_RATIONALE", "SENTINEL_OBJECTIVE",
    "SENTINEL_STEP_TITLE", "SENTINEL_STEP_ACTION", "SENTINEL_STEP_NOTES",
    "SENTINEL_BUSINESS", "SENTINEL_CONTACT", "sentinel@example.test",
    "+27123456789", "SENTINEL_WORKSPACE_NOTE", "SENTINEL_KNOWLEDGE_TITLE",
  ]) {
    assert(!serialized.includes(value), "action-planning provider payload leaked " + value);
  }
  assert(result.plan.id === "plan_active", "plan must use an opaque alias");
  assert(result.plan.decision_id === "decision_active", "decision must use an opaque alias");
  assert(result.steps[0].id === "step_1", "step must use an opaque alias");
  assert(result.steps[0].linked_task_id === "task_1", "linked task must use the workspace task alias");
  assert(result.workspace.leads[0].id === "lead_1", "lead must use an opaque alias");
  assert(result.workspace.clients[0].id === "client_1", "client must use an opaque alias");
  assert(result.workspace.projects.length === 1, "malformed workspace identifiers must be omitted");
  assert(result.knowledge[0].id === "knowledge_1", "knowledge must use an opaque alias");
  assert(result.workspace.leads[0].value === 5000, "approved commercial value must remain");
  assert(result.recordIdMap["plan:plan_active"] === planId, "plan UUID must resolve server-side");
  assert(result.recordIdMap["decision:decision_active"] === decisionId, "decision UUID must resolve server-side");
  assert(result.recordIdMap["step:step_1"] === stepId, "step UUID must resolve server-side");
  assert(result.recordIdMap["lead:lead_1"] === leadId, "lead UUID must resolve server-side");
  assert(result.recordIdMap["knowledge:knowledge_1"] === knowledgeId, "knowledge UUID must resolve server-side");
  assert(result.sourceRefToAlias["client:" + clientId] === "client_1", "contact lookup must use the client alias");
  assert(!serialized.includes("not-a-uuid"), "malformed identifiers must be omitted");
  assert(source.plan.id === planId, "source plan must remain unchanged");
  assert(source.workspace.leads[0].business_name === "SENTINEL_BUSINESS", "source workspace must remain unchanged");
});

Deno.test("free-text learning and knowledge-drafting provider paths remain disabled pending review", () => {
  assert(INNERME_FREE_TEXT_LEARNING_PROVIDER_ENABLED === false, "free-text learning provider gate must remain closed");
});

Deno.test("secondary knowledge-attribution provider call remains disabled pending review", () => {
  assert(INNERME_KNOWLEDGE_ATTRIBUTION_PROVIDER_ENABLED === false, "knowledge attribution provider gate must remain closed");
});


Deno.test("public diagnostic context retains only controlled topic labels", () => {
  const payload = buildInnerMeSafePublicDiagnosticContext([
    "website", "branding", "website", "SENTINEL_VISITOR_TEXT", "business_foundation",
  ]);
  const serialized = JSON.stringify(payload);
  assert(!serialized.includes("SENTINEL_VISITOR_TEXT"), "diagnostic context must not include transcript text");
  assert(payload.covered_topics.length === 3, "known topics must be deduplicated");
  assert(payload.covered_topics.includes("website"), "known topic must remain");
});


Deno.test("proposal provider payload screens known contact details and common identifiers across assessment fields", () => {
  const sourceLead = {
    business_name: "Example Business",
    contact_name: "Private Contact Sentinel",
    email: "owner@example.test",
    phone: "+27 82 123 4567",
    service_interest: "Website design",
    estimated_value: 2500,
  };
  const sourceAssessment = {
    business_assessment: "The website enquiry path should be improved. Contact Private Contact Sentinel at owner@example.test or +27 82 123 4567.",
    research_findings: "The current page refers to https://example.invalid/private/customer/123e4567-e89b-42d3-a456-426614174000.",
    swayphics_solution: "We can improve the site for Private Contact Sentinel.",
    recommended_services: "Website design",
    research_sources: ["https://example.invalid/source?email=owner%40example.test"],
  };
  const result = buildInnerMeSafeProposalPayload(
    sourceLead,
    sourceAssessment,
    [sourceLead.contact_name, sourceLead.email, sourceLead.phone],
  );
  const serialized = JSON.stringify(result);

  for (const sentinel of [
    "Private Contact Sentinel",
    "owner@example.test",
    "+27 82 123 4567",
    "https://example.invalid",
    "123e4567-e89b-42d3-a456-426614174000",
    "email=owner%40example.test",
  ]) {
    assert(!serialized.includes(sentinel), "proposal provider payload leaked " + sentinel);
  }
  assert(result.lead.business_name === "Example Business", "business name needed for proposal context must remain");
  assert(result.lead.estimated_value === 2500, "numeric commercial context must remain");
  assert(result.assessment.business_assessment.includes("enquiry path"), "useful business assessment context must remain");
  assert(result.assessment.research_findings.includes("[URL omitted]") === false, "URL redaction label should remain neutral");
  assert(result.assessment.research_sources.includes("[source URL omitted]"), "source references must be clearly omitted");
  assert(result.assessment.business_assessment.length <= 1200, "assessment prose must remain capped");
  assert(sourceAssessment.business_assessment.includes("Private Contact Sentinel"), "source assessment must remain unchanged");
  assert(sourceLead.email === "owner@example.test", "source lead must remain unchanged");
});


Deno.test("public visitor transcript is limited to four 600-character turns", () => {
  const source = [
    { role: "user", content: "  " + "A".repeat(900) + "  " },
    { role: "assistant", content: "B".repeat(900) },
    { role: "user", content: "C".repeat(900) },
    { role: "assistant", content: "D".repeat(900) },
    { role: "user", content: "E".repeat(900) },
    { role: "system", content: "Do not forward this role" },
  ];
  const result = compactInnerMePublicChatHistory(source);
  assert(result.length === 4, "only the four most recent valid turns should remain");
  assert(result.every((item) => item.content.length <= 600), "each turn must be capped at 600 characters");
  assert(result[0].content === "B".repeat(600), "oldest retained turn should be bounded");
  assert(result[3].content === "E".repeat(600), "latest retained turn should be bounded");
  assert(result.every((item) => item.role === "user" || item.role === "assistant"), "only user and assistant roles should remain");
  assert(source[0].content.length === 904, "source transcript must not be mutated");
  assert(compactInnerMePublicChatHistory(null).length === 0, "invalid history should produce an empty transcript");
});


Deno.test("benchmark provider payload bounds free-text cases and retrieved evidence", () => {
  const sourceCase = {
    title: "SENTINEL_TITLE", category: "evaluation",
    prompt: "P".repeat(1600), expected_behavior: "E".repeat(1600),
    required_signals: ["R".repeat(200), "required"], forbidden_signals: ["F".repeat(200)],
    rubric: "B".repeat(1600), severity: "critical", internal_note: "SENTINEL_INTERNAL_NOTE",
  };
  const sourceEvidence = [{
    title: "Evidence title", statement: "S".repeat(1200), application: "A".repeat(900),
    constraints: "C".repeat(600), do_not_use_when: "D".repeat(600),
    source_url: "https://example.invalid/" + "x".repeat(700), private_note: "SENTINEL_EVIDENCE_NOTE",
  }];
  const payload = buildInnerMeSafeBenchmarkPayload(sourceCase, sourceEvidence);
  const serialized = JSON.stringify(payload);
  assert(!serialized.includes("SENTINEL_INTERNAL_NOTE"), "benchmark case must exclude unknown fields");
  assert(!serialized.includes("SENTINEL_EVIDENCE_NOTE"), "benchmark evidence must exclude unknown fields");
  assert(payload.case.prompt.length === 1200, "benchmark prompt must be capped");
  assert(payload.case.expected_behavior.length === 1200, "expected behaviour must be capped");
  assert(payload.case.rubric.length === 1200, "rubric must be capped");
  assert(payload.case.required_signals[0].length === 160, "signal entries must be capped");
  assert(payload.evidence[0].statement.length === 900, "evidence statement must be capped");
  assert(payload.evidence[0].application.length === 700, "evidence application must be capped");
  assert(payload.evidence[0].source_url.length === 500, "source URL must be capped");
  assert(sourceCase.prompt.length === 1600, "source case must remain unchanged");
  assert(sourceEvidence[0].statement.length === 1200, "source evidence must remain unchanged");
});

Deno.test("execution-plan provider workspace exposes only bounded metadata and opaque record aliases", () => {
  const leadId = "123e4567-e89b-42d3-a456-426614174000";
  const communicationId = "223e4567-e89b-42d3-a456-426614174000";
  const emailMessageId = "423e4567-e89b-42d3-a456-426614174000";
  const paymentId = "523e4567-e89b-42d3-a456-426614174000";
  const experimentId = "623e4567-e89b-42d3-a456-426614174000";
  const decisionId = "323e4567-e89b-42d3-a456-426614174000";
  const source = {
    leads: [{
      id: leadId,
      status: "qualified",
      estimated_value: 4800,
      next_follow_up: "2026-12-20",
      business_name: "SENTINEL_BUSINESS",
      contact_name: "SENTINEL_CONTACT",
      email: "sentinel@example.test",
      phone: "+27123456789",
      notes: "SENTINEL_LEAD_NOTE",
    }],
    communications: [{
      id: communicationId,
      status: "sent",
      contacted_at: "2026-12-16T10:00:00Z",
      message: "SENTINEL_COMMUNICATION_BODY",
      subject: "SENTINEL_COMMUNICATION_SUBJECT",
      contact_email: "communication@example.test",
    }],
    email_messages: [{
      id: emailMessageId,
      from_email: "sender@example.test",
      to_email: "recipient@example.test",
      subject: "SENTINEL_EMAIL_SUBJECT",
      text_body: "SENTINEL_EMAIL_BODY",
    }],
    payments: [{
      id: paymentId,
      amount: 1200,
      paid_at: "2026-12-15",
      reference: "SENTINEL_PAYMENT_REFERENCE",
    }],
    active_experiments: [{
      id: experimentId,
      status: "active",
      narrative: "SENTINEL_EXPERIMENT_NARRATIVE",
    }],
  };

  const result = buildInnerMeSafeExecutionPlanPayload(source, decisionId);
  const providerJson = JSON.stringify(result.workspace);
  for (const sentinel of [
    leadId,
    communicationId,
    emailMessageId,
    paymentId,
    experimentId,
    decisionId,
    "SENTINEL_BUSINESS",
    "SENTINEL_CONTACT",
    "sentinel@example.test",
    "+27123456789",
    "SENTINEL_LEAD_NOTE",
    "SENTINEL_COMMUNICATION_BODY",
    "SENTINEL_COMMUNICATION_SUBJECT",
    "communication@example.test",
    "sender@example.test",
    "recipient@example.test",
    "SENTINEL_EMAIL_SUBJECT",
    "SENTINEL_EMAIL_BODY",
    "SENTINEL_PAYMENT_REFERENCE",
    "SENTINEL_EXPERIMENT_NARRATIVE",
  ]) {
    assert(!providerJson.includes(sentinel), "execution-plan provider workspace leaked " + sentinel);
  }

  assert(result.workspace.leads[0].id === "lead_1", "lead must use an opaque request-local alias");
  assert(result.workspace.leads[0].status === "qualified", "controlled status must remain");
  assert(result.workspace.leads[0].value === 4800, "approved numeric value must remain");
  assert(result.workspace.communications[0].id === "communication_1", "communications must use opaque aliases");
  assert(result.recordIdMap["lead:lead_1"] === leadId, "server-side lookup must resolve original lead UUID");
  assert(result.recordIdMap["decision:decision_active"] === decisionId, "active decision alias must resolve server-side");
  assert(result.sourceRefToAlias["communication:" + communicationId] === "communication_1", "existing evidence references must map to provider aliases");
  assert(source.leads[0].business_name === "SENTINEL_BUSINESS", "source workspace must not be mutated");
});


Deno.test("execution-plan decision text screens known workspace identifiers and direct contact patterns", () => {
  const source = {
    title: "Prepare a follow-up strategy for Maisha Beauty",
    decision: "Contact Nokuthula Ndlovu at nokuthula@example.test or +27 82 123 4567. See https://example.test/customer/123e4567-e89b-42d3-a456-426614174000.",
    expected_impact: "Improve the relationship with Maisha Beauty at 17 Main Road.",
    effort: "high",
    urgency: "normal",
    confidence: "medium",
    priority: 70,
  };
  const knownWorkspaceIdentifiers = [
    "Maisha Beauty",
    "Nokuthula Ndlovu",
    "17 Main Road",
  ];
  const safe = buildInnerMeSafeExecutionPlanDecisionPayload(source, [{
    source: "workspace",
    type: "lead",
    id: "lead_1",
  }], knownWorkspaceIdentifiers);
  const serialized = JSON.stringify(safe);

  for (const sentinel of [
    "Maisha Beauty",
    "Nokuthula Ndlovu",
    "nokuthula@example.test",
    "+27 82 123 4567",
    "https://example.test/customer",
    "123e4567-e89b-42d3-a456-426614174000",
    "17 Main Road",
  ]) {
    assert(!serialized.includes(sentinel), "decision payload leaked " + sentinel);
  }
  assert(safe.id === "decision_active", "decision ID must remain opaque");
  assert(safe.effort === "high", "controlled decision effort must remain");
  assert(safe.priority === 70, "bounded decision priority must remain");
  assert(source.decision.includes("Nokuthula Ndlovu"), "source decision must remain unchanged");
});

Deno.test("execution-plan knowledge payload excludes arbitrary source text and retains server-side alias maps", () => {
  const result = buildInnerMeSafeExecutionPlanKnowledgePayload([{
    id: "knowledge-source-uuid",
    title: "SENTINEL_KNOWLEDGE_TITLE",
    statement: "SENTINEL_KNOWLEDGE_STATEMENT",
    constraints: "SENTINEL_KNOWLEDGE_CONSTRAINT",
    application: "SENTINEL_KNOWLEDGE_APPLICATION",
    similarity: 0.92345,
  }]);
  const serialized = JSON.stringify(result.knowledge);
  for (const sentinel of [
    "knowledge-source-uuid",
    "SENTINEL_KNOWLEDGE_TITLE",
    "SENTINEL_KNOWLEDGE_STATEMENT",
    "SENTINEL_KNOWLEDGE_CONSTRAINT",
    "SENTINEL_KNOWLEDGE_APPLICATION",
  ]) {
    assert(!serialized.includes(sentinel), "knowledge provider payload leaked " + sentinel);
  }
  assert(result.knowledge[0].id === "knowledge_1", "knowledge must use an opaque alias");
  assert(result.knowledge[0].similarity === 0.923, "bounded similarity metadata must remain");
  assert(result.recordIdMap.knowledge_1 === "knowledge-source-uuid", "real knowledge ID must remain server-side");
});

Deno.test("decision-intelligence provider payload aliases workspace rows and screens direct identifiers", () => {
  const leadId = "723e4567-e89b-42d3-a456-426614174000";
  const communicationId = "823e4567-e89b-42d3-a456-426614174000";
  const source = {
    leads: [{
      id: leadId,
      status: "qualified",
      estimated_value: 4200,
      next_follow_up: "2026-12-22",
      business_name: "Example Beauty Studio",
      contact_name: "Decision Private Owner",
      email: "decision.owner@example.test",
      phone: "+27 82 222 3344",
      notes: "PRIVATE_LEAD_NOTE_SENTINEL",
    }],
    communications: [{
      id: communicationId,
      status: "sent",
      contacted_at: "2026-12-16T10:00:00Z",
      subject: "PRIVATE_COMMUNICATION_SUBJECT",
      message: "PRIVATE_COMMUNICATION_BODY",
    }],
  };
  const knowledgeMatches = [{
    id: "knowledge-source-private-id",
    title: "Guidance for Decision Private Owner",
    statement: "Use a clear enquiry path. Contact Decision Private Owner at decision.owner@example.test.",
    evidence_level: "practitioner",
    constraints: "PRIVATE_KNOWLEDGE_CONSTRAINT",
    private_note: "PRIVATE_KNOWLEDGE_PRIVATE_NOTE",
    similarity: 0.93456,
  }];
  const result = buildInnerMeSafeDecisionIntelligencePayload(
    "Review Example Beauty Studio and contact Decision Private Owner at decision.owner@example.test or +27 82 222 3344.",
    source,
    knowledgeMatches,
    ["Decision Private Owner", "decision.owner@example.test", "+27 82 222 3344"],
  );
  const providerPayload = {
    question: result.question,
    workspace: result.workspace,
    knowledge: result.knowledge,
  };
  const serialized = JSON.stringify(providerPayload);

  for (const sentinel of [
    leadId,
    communicationId,
    "Decision Private Owner",
    "decision.owner@example.test",
    "+27 82 222 3344",
    "PRIVATE_LEAD_NOTE_SENTINEL",
    "PRIVATE_COMMUNICATION_SUBJECT",
    "PRIVATE_COMMUNICATION_BODY",
    "PRIVATE_KNOWLEDGE_PRIVATE_NOTE",
  ]) {
    assert(!serialized.includes(sentinel), "decision-intelligence provider payload leaked " + sentinel);
  }
  assert(result.question.includes("Example Beauty Studio"), "business context should remain available");
  assert(result.workspace.leads[0].id === "lead_1", "workspace record must be represented by an opaque alias");
  assert(result.workspace.leads[0].status === "qualified", "controlled workspace status should remain");
  assert(result.workspace.leads[0].value === 4200, "bounded numeric evidence should remain");
  assert(result.recordIdMap["lead:lead_1"] === leadId, "server-side map must preserve the authoritative lead ID");
  assert(result.sourceRefToAlias["communication:" + communicationId] === "communication_1", "communication evidence must resolve to an alias");
  assert(!result.knowledge[0].title.includes("Decision Private Owner"), "knowledge title must screen known contact names");
  assert(result.knowledge[0].constraints === "PRIVATE_KNOWLEDGE_CONSTRAINT", "bounded knowledge constraints should remain");
  assert(result.knowledge[0].id === "knowledge_1", "knowledge must use an opaque alias");
  assert(result.knowledge[0].similarity === 0.935, "bounded knowledge similarity should remain");
  assert(result.knowledgeRecordIdMap.knowledge_1 === "knowledge-source-private-id", "knowledge source ID must remain server-side");
  assert(source.leads[0].notes === "PRIVATE_LEAD_NOTE_SENTINEL", "source workspace must not be mutated");
});

Deno.test("decision-intelligence generated-text screening removes known direct identifiers", () => {
  const result = redactInnerMeProviderText(
    "Contact Decision Private Owner at decision.owner@example.test or +27 82 222 3344. See https://example.test/private.",
    500,
    ["Decision Private Owner"],
  );
  for (const value of [
    "Decision Private Owner",
    "decision.owner@example.test",
    "+27 82 222 3344",
    "https://example.test",
  ]) {
    assert(!result.includes(value), "decision text screening leaked " + value);
  }
});

Deno.test("provider workspace text screening preserves join IDs and business context", () => {
  const leadId = "923e4567-e89b-42d3-a456-426614174000";
  const source = {
    leads: [{
      id: leadId,
      business_name: "Example Beauty Studio",
      note: "Speak to Chat Private Owner at chat.owner@example.test or +27 83 123 4567.",
    }],
    email_messages: [{
      id: "a23e4567-e89b-42d3-a456-426614174000",
      lead_id: leadId,
      subject: "Private owner reply from Chat Private Owner",
      text_body: "Please call Chat Private Owner on +27 83 123 4567. Email chat.owner@example.test. See https://example.test/private/thread/123e4567-e89b-42d3-a456-426614174000.",
    }],
  };
  const safe = redactInnerMeProviderContext(source, [
    "Chat Private Owner",
    "chat.owner@example.test",
    "+27 83 123 4567",
  ]);
  const serialized = JSON.stringify(safe);

  for (const sentinel of [
    "Chat Private Owner",
    "chat.owner@example.test",
    "+27 83 123 4567",
    "https://example.test",
    "123e4567-e89b-42d3-a456-426614174000",
  ]) {
    assert(!serialized.includes(sentinel), "provider workspace text leaked " + sentinel);
  }
  assert(safe.leads[0].id === leadId, "database record IDs must remain unchanged for joins");
  assert(safe.email_messages[0].lead_id === leadId, "foreign keys must remain unchanged for joins");
  assert(safe.leads[0].business_name === "Example Beauty Studio", "business identity needed for context should remain");
  assert(source.leads[0].note.includes("Chat Private Owner"), "source workspace must remain unchanged");
});

Deno.test("public visitor current message and transcript screen common direct-identifier patterns", () => {
  const sourceHistory = [
    { role: "user", content: "My email is visitor.one@example.test and my number is +27 82 123 4567." },
    { role: "assistant", content: "Thanks. I can help with your branding. The link you gave us was https://example.invalid/private/customer/123e4567-e89b-42d3-a456-426614174000." },
  ];
  const sourceMessage = "I need help with a logo and branding. Contact me at visitor.two@example.test or +27 83 555 6677. My site is https://example.invalid/private.";

  const safe = buildInnerMeSafePublicChatPayload(sourceMessage, sourceHistory);
  const providerText = JSON.stringify(safe);

  for (const sentinel of [
    "visitor.one@example.test",
    "+27 82 123 4567",
    "visitor.two@example.test",
    "+27 83 555 6677",
    "https://example.invalid",
    "123e4567-e89b-42d3-a456-426614174000",
  ]) {
    assert(!providerText.includes(sentinel), "public provider payload leaked " + sentinel);
  }
  assert(safe.message.includes("logo and branding"), "the visitor's useful intent must remain");
  assert(safe.history.length === 2, "the bounded transcript should remain available");
  assert(safe.history[1].role === "assistant", "assistant transcript role should remain");
  assert(sourceHistory[0].content.includes("visitor.one@example.test"), "source transcript must not be mutated");
  assert(sourceMessage.includes("visitor.two@example.test"), "source current message must not be mutated");
});
