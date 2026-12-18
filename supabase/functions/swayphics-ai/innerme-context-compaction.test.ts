import { compactInnerMeContextForModel, compactInnerMeContextToByteBudget, INNERME_WORKSPACE_CONTEXT_MARKER, compactInnerMeChatHistory, INNERME_CHAT_HISTORY_MAX_TURNS, INNERME_CHAT_HISTORY_MAX_CHARS_PER_TURN, omitInnerMeDuplicatedChatHistory } from "./innerme-context-compaction.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("workspace context marker is shared and retains literal newline boundaries", () => {
  assert(
    INNERME_WORKSPACE_CONTEXT_MARKER === "\n\nCURRENT SWAYPHICS WORKSPACE DATA (JSON):\n",
    "request fitting and prompt assembly must use the same literal workspace suffix marker",
  );
  const payload = { record_id: "lead-1", name: "A full business name" };
  const assembled = "ADMIN QUESTION" + INNERME_WORKSPACE_CONTEXT_MARKER + JSON.stringify(payload);
  const markerIndex = assembled.lastIndexOf(INNERME_WORKSPACE_CONTEXT_MARKER);
  assert(markerIndex >= 0, "the workspace marker must be discoverable in the assembled prompt");
  assert(
    JSON.parse(assembled.slice(markerIndex + INNERME_WORKSPACE_CONTEXT_MARKER.length)).record_id === "lead-1",
    "the JSON suffix after the shared marker must parse without losing record identity",
  );
});

Deno.test("all retrieved leads and due-sorted follow-ups survive normal workspace compaction", () => {
  const source = {
    business_date_johannesburg: "2026-10-14",
    workspace_source_record_counts: { leads: 17, followups: 22, communications: 40 },
    leads: Array.from({ length: 17 }, (_, index) => ({
      id: "lead-" + index,
      business_name: "Prospect " + index,
      status: index === 0 ? "new" : "contacted",
      estimated_value: 1500 + index,
    })),
    followups: Array.from({ length: 22 }, (_, index) => ({
      id: "follow-up-" + index,
      status: "pending",
      scheduled_for: "2026-10-" + String(14 + Math.min(index, 17)).padStart(2, "0"),
      lead_id: "lead-" + index,
    })),
    communications: Array.from({ length: 40 }, (_, index) => ({
      id: "communication-" + index,
      message: "Message " + index,
    })),
  };

  const result = compactInnerMeContextForModel(source);
  assert(result.leads.length === 17, "all 17 retrieved leads must remain available");
  assert(result.followups.length === 22, "all 22 retrieved follow-ups must remain available");
  assert(result.communications.length === 6, "only a bounded recent communication sample should be sent");
  assert(result.workspace_source_record_counts.leads === 17, "the exact source count must survive compaction");
  assert(result.workspace_source_record_counts.followups === 22, "the follow-up source count must survive compaction");
  assert(result.business_date_johannesburg === "2026-10-14", "the business timezone date must survive compaction");
  assert(source.leads.length === 17 && source.followups.length === 22, "compaction must not mutate source context");
});

Deno.test("aggressive size compaction preserves critical pipeline records and counts", () => {
  const source = {
    workspace_source_record_counts: { leads: 17, followups: 22, communications: 40 },
    leads: Array.from({ length: 17 }, (_, index) => ({ id: "lead-" + index, business_name: "Prospect " + index })),
    followups: Array.from({ length: 22 }, (_, index) => ({ id: "follow-up-" + index, status: "pending" })),
    communications: Array.from({ length: 40 }, (_, index) => ({ id: "communication-" + index, message: "x".repeat(200) })),
  };

  const result = compactInnerMeContextForModel(source, {
    maxArrayItems: 1,
    maxStringChars: 60,
    maxObjectKeys: 18,
    maxDepth: 3,
    aggressive: true,
  });
  assert(result.leads.length === 17, "aggressive compaction must preserve all retrieved leads below its critical limit");
  assert(result.followups.length === 22, "aggressive compaction must preserve all retrieved follow-ups below its critical limit");
  assert(result.communications.length === 2, "aggressive compaction must bound high-volume communications");
  assert(result.workspace_source_record_counts.leads === 17, "source counts must survive aggressive compaction");
});

Deno.test("collections exceeding the critical budget remain explicitly countable", () => {
  const source = {
    workspace_source_record_counts: { leads: 40 },
    leads: Array.from({ length: 40 }, (_, index) => ({ id: "lead-" + index })),
  };
  const result = compactInnerMeContextForModel(source, { aggressive: true });
  assert(result.leads.length === 24, "aggressive compaction must enforce a bounded critical collection size");
  assert(result.workspace_source_record_counts.leads === 40, "the model must be told the source collection exceeded the transmitted sample");
});


Deno.test("ultra-compaction keeps workspace context under the 24 KB provider request budget", () => {
  const leadFields = {
    contact_name: "Contact Name",
    service_interest: "Website design and setup",
    status: "contacted",
    estimated_value: 3950,
    next_follow_up: "2026-10-18",
    last_contacted_at: "2026-10-07T10:00:00.000Z",
    created_at: "2026-09-01T10:00:00.000Z",
    updated_at: "2026-10-07T10:00:00.000Z",
    source: "email",
    notes: "Long note ".repeat(45),
    business_assessment: "Assessment detail ".repeat(60),
    research_findings: "Research detail ".repeat(60),
    swayphics_solution: "Solution detail ".repeat(60),
  };
  const followupFields = {
    status: "pending",
    scheduled_for: "2026-10-15",
    channel: "WhatsApp",
    note: "Automatic reminder detail ".repeat(25),
    created_at: "2026-10-01T10:00:00.000Z",
    completed_at: null,
    provider_metadata: "metadata ".repeat(50),
  };
  const source = {
    generated_at: "2026-10-14T10:00:00.000Z",
    business_date_johannesburg: "2026-10-14",
    user_email: "admin@example.invalid",
    query_failures: [],
    workspace_source_record_counts: {
      leads: 19, followups: 27, clients: 50, projects: 50, tasks: 50,
      quotes: 50, payments: 50, enquiries: 5, invoices: 50, portal_requests: 50,
      communications: 100, activities: 60, email_messages: 100,
    },
    workspace_model_context_record_counts: {
      leads: 19, followups: 27, clients: 50, projects: 50, tasks: 50,
      quotes: 50, payments: 50, enquiries: 5, invoices: 50, portal_requests: 50,
      communications: 100, activities: 60, email_messages: 100,
    },
    leads: Array.from({ length: 19 }, (_, index) => ({
      id: "00000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      business_name: "HMS Car Radio and Aircon Fitment Centre - Prospect " + index,
      ...leadFields,
    })),
    followups: Array.from({ length: 27 }, (_, index) => ({
      id: "10000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      lead_id: "00000000-0000-0000-0000-" + String(index % 19).padStart(12, "0"),
      client_id: null,
      ...followupFields,
    })),
    enquiries: Array.from({ length: 5 }, (_, index) => ({
      id: "20000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      name: "Test contact " + index,
      service: "Website Design",
      status: "new",
      message: "Gibberish and sample text ".repeat(25),
      created_at: "2026-09-01T10:00:00.000Z",
    })),
    clients: Array.from({ length: 50 }, (_, index) => ({
      id: "60000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      business_name: "Client Business " + index,
      contact_name: "Contact " + index,
      status: "active",
      source_lead_id: "00000000-0000-0000-0000-" + String(index % 19).padStart(12, "0"),
      created_at: "2026-09-01T10:00:00.000Z",
      updated_at: "2026-10-01T10:00:00.000Z",
    })),
    projects: Array.from({ length: 50 }, (_, index) => ({
      id: "70000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      client_id: "60000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      name: "Client Website Project " + index,
      service: "Website design",
      description: "Project description ".repeat(60),
      status: "in progress",
      value: 3950,
      due_date: "2026-10-20",
      payment_status: "unpaid",
      created_at: "2026-09-01T10:00:00.000Z",
      completed_at: null,
    })),
    tasks: Array.from({ length: 50 }, (_, index) => ({
      id: "80000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      title: "Urgent delivery task " + index,
      description: "Task description ".repeat(60),
      status: "open",
      priority: "high",
      due_date: "2026-10-15",
      lead_id: "00000000-0000-0000-0000-" + String(index % 19).padStart(12, "0"),
      client_id: null,
      project_id: "70000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      created_at: "2026-09-01T10:00:00.000Z",
      completed_at: null,
    })),
    quotes: Array.from({ length: 50 }, (_, index) => ({
      id: "90000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      quote_number: "Q-" + index,
      title: "Website proposal " + index,
      lead_id: "00000000-0000-0000-0000-" + String(index % 19).padStart(12, "0"),
      client_id: null,
      amount: 3950,
      status: "sent",
      valid_until: "2026-10-20",
      created_at: "2026-10-01T10:00:00.000Z",
    })),
    payments: Array.from({ length: 50 }, (_, index) => ({
      id: "a0000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      invoice_id: "b0000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      client_id: "60000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      amount: 3950,
      status: "pending",
      paid_at: null,
      created_at: "2026-10-01T10:00:00.000Z",
    })),
    invoices: Array.from({ length: 50 }, (_, index) => ({
      id: "b0000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      invoice_number: "INV-" + index,
      client_id: "60000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      project_id: "70000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      issue_date: "2026-10-01",
      due_date: "2026-10-15",
      status: "unpaid",
      total: 3950,
      amount_paid: 0,
      amount_outstanding: 3950,
      created_at: "2026-10-01T10:00:00.000Z",
      archived: false,
    })),
    portal_requests: Array.from({ length: 50 }, (_, index) => ({
      id: "c0000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      client_id: "60000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      request_type: "revision",
      status: "open",
      created_at: "2026-10-01T10:00:00.000Z",
      updated_at: "2026-10-01T10:00:00.000Z",
      due_date: "2026-10-15",
      subject: "Project revision " + index,
      description: "Client revision detail ".repeat(60),
    })),
    communications: Array.from({ length: 100 }, (_, index) => ({
      id: "30000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      message: "Communication history ".repeat(100),
    })),
    activities: Array.from({ length: 60 }, (_, index) => ({
      id: "40000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      description: "Activity details ".repeat(100),
    })),
    email_messages: Array.from({ length: 100 }, (_, index) => ({
      id: "50000000-0000-0000-0000-" + String(index).padStart(12, "0"),
      subject: "Email thread " + index,
      text_body: "Email body text ".repeat(100),
    })),
    innerme_business_brain: {
      agents: Array.from({ length: 30 }, (_, index) => ({
        id: "agent-" + index,
        name: "Specialist agent " + index,
        instructions: "Detailed agent instructions ".repeat(200),
      })),
    },
  };

  const workspace = compactInnerMeContextForModel(source, {
    maxArrayItems: 1,
    maxStringChars: 28,
    maxObjectKeys: 18,
    maxDepth: 3,
    aggressive: true,
    ultraCompact: true,
  });
  const contextBytes = new TextEncoder().encode(JSON.stringify(workspace)).byteLength;
  const requestBody = {
    systemInstruction: { parts: [{ text: "s".repeat(9500) }] },
    contents: [{ role: "user", parts: [{
      text: "Highest-value moves for today. " + "Review the real workspace and rank priorities. ".repeat(25) +
        INNERME_WORKSPACE_CONTEXT_MARKER + JSON.stringify(workspace),
    }] }],
    generationConfig: { maxOutputTokens: 2048 },
  };
  const requestBytes = new TextEncoder().encode(JSON.stringify(requestBody)).byteLength;

  assert(workspace.leads.length === 19, "all leads fit with compact operational fields");
  assert(workspace.leads[0].business_name === "HMS Car Radio and Aircon Fitment Centre - Prospect 0", "emergency compaction must preserve the full business name even when maxStringChars is 28");
  assert(workspace.followups.length === 9, "nearest scheduled follow-up records are bounded");
  assert(workspace.leads[0].id === "00000000-0000-0000-0000-000000000000", "UUIDs must not be truncated");
  assert(workspace.followups[0].lead_id === "00000000-0000-0000-0000-000000000000", "linked UUIDs must not be truncated");
  assert(workspace.workspace_source_record_counts.followups === 27, "source count must retain all retrieved follow-ups");
  assert(workspace.workspace_compacted_record_counts.followups === 9, "compacted count must show the sampled follow-up records");
  assert(workspace.clients.length === 2 && workspace.projects.length === 2, "client and project details must be sharply bounded");
  assert(workspace.tasks.length === 3 && workspace.quotes.length === 2, "task and quote details must be sharply bounded");
  assert(workspace.payments.length === 2 && workspace.invoices.length === 2, "payment and invoice details must be sharply bounded");
  assert(workspace.portal_requests.length === 1 && workspace.enquiries.length === 3, "other operational collections must be sharply bounded");
  assert(workspace.workspace_source_record_counts.tasks === 50, "counts must remain exact even when task detail is sampled");
  assert(!("innerme_business_brain" in workspace), "oversized optional business-brain details are omitted");
  assert(contextBytes < 14000, "ultra-compacted workspace should remain bounded");
  assert(requestBytes < 24000, "request must fit under 24 KB; actual=" + requestBytes + " bytes, workspace=" + contextBytes + " bytes");
  assert(typeof workspace.context_compaction_note === "string", "the answer generator must know that record details were compacted");
});


Deno.test("final request-envelope budget compaction keeps lead identities and timing fields", () => {
  const source = {
    generated_at: "2026-10-15T08:00:00.000Z",
    business_date_johannesburg: "2026-10-15",
    workspace_source_record_counts: { leads: 19, followups: 12, tasks: 20, communications: 80 },
    workspace_model_context_record_counts: { leads: 19, followups: 12, tasks: 20, communications: 80 },
    workspace_temporal_guidance: {
      business_date_johannesburg: "2026-10-15",
      lead_followup_date_counts: { overdue: 2, due_today: 3, upcoming: 4, unscheduled_or_unknown: 10 },
    },
    workspace_model_context_exclusion_counts: { self_owned_leads: 1, self_or_test_enquiries: 1 },
    leads: Array.from({ length: 19 }, (_, index) => ({
      id: "lead-" + index,
      business_name: "Full Legal Business Name For Prospect " + index,
      status: "contacted",
      estimated_value: 1500 + index,
      effective_follow_up_date: index === 0 ? "2026-10-15" : null,
      effective_follow_up_timing: index === 0 ? "due_today" : "unscheduled_or_unknown",
      effective_follow_up_source: index === 0 ? "linked_pending_follow_up" : "none",
      linked_pending_followup_count: index === 0 ? 1 : 0,
    })),
    followups: Array.from({ length: 12 }, (_, index) => ({
      id: "followup-" + index,
      lead_id: "lead-" + index,
      status: "pending",
      scheduled_for: "2026-10-15",
      scheduled_timing: "due_today",
    })),
    tasks: Array.from({ length: 20 }, (_, index) => ({ id: "task-" + index, title: "Urgent task " + index })),
    communications: Array.from({ length: 80 }, (_, index) => ({ id: "communication-" + index, message: "Long communication detail ".repeat(80) })),
    connected_context: { bulky: "Detailed linked context ".repeat(5000) },
    innerme_business_brain: { agents: Array.from({ length: 50 }, (_, index) => ({ name: "agent " + index, instructions: "instructions ".repeat(100) })) },
  };
  const marker = INNERME_WORKSPACE_CONTEXT_MARKER;
  const prefix = "ADMIN QUESTION:\nWhat are my highest-value moves for today?\n\nFOCUSED RECORD DIRECTIVE:\nnone\n\nWORKSPACE INTEGRITY RULES:\n" + "Operational instruction ".repeat(130);
  const requestBody: any = {
    systemInstruction: { parts: [{ text: "s".repeat(9500) }] },
    contents: [{ role: "user", parts: [{ text: prefix }] }],
    generationConfig: { maxOutputTokens: 2048 },
  };
  const measure = () => new TextEncoder().encode(JSON.stringify(requestBody)).byteLength;
  const markerBytes = new TextEncoder().encode(marker).byteLength;
  const availableWorkspaceBytes = 24000 - measure() - markerBytes;
  const compacted = compactInnerMeContextToByteBudget(source, availableWorkspaceBytes);
  requestBody.contents[0].parts[0].text = prefix + marker + JSON.stringify(compacted);
  const actualBytes = measure();

  assert(actualBytes <= 24000, "the final serialized request must fit the provider cap; actual=" + actualBytes);
  assert(compacted.leads.some((lead: any) => lead.business_name === "Full Legal Business Name For Prospect 0"), "full lead names must survive final-budget compaction");
  assert(compacted.leads.some((lead: any) => lead.effective_follow_up_timing === "due_today"), "deterministic follow-up timing must survive final-budget compaction");
  assert(compacted.workspace_source_record_counts.leads === 19, "unfiltered source counts must survive final-budget compaction");
  assert(source.leads.length === 19 && source.communications.length === 80, "compaction must not mutate the source workspace");
});


Deno.test("email body fields keep the ordinary string budget unless content is explicitly requested", () => {
  const source = { email_messages: [{ id: "email-1", text_body: "x".repeat(1500) }] };
  const ordinary = compactInnerMeContextForModel(source, { maxStringChars: 220 });
  assert(ordinary.email_messages[0].text_body.length === 220, "default compaction must keep email body text at the normal context limit");
  const explicit = compactInnerMeContextForModel(source, { maxStringChars: 220, emailBodyMaxChars: 1200 });
  assert(explicit.email_messages[0].text_body.length === 1200, "explicit email requests may retain a useful but bounded excerpt");
  assert(source.email_messages[0].text_body.length === 1500, "compaction must not mutate source email content");
});


Deno.test("provider-safe compaction removes direct contact fields and unreviewed context", () => {
  const source = {
    generated_at: "2026-12-14T12:00:00.000Z",
    workspace_focused_record_lookup_status: "resolved",
    workspace_loaded_collections: ["leads", "followups"],
    workspace_loaded_business_brain_collections: ["preferences"],
    workspace_retrieval_plan: { profile: "routine_chat", reason: "matched lead question" },
    workspace_source_record_counts: { leads: 1, followups: 2 },
    query_failures: ["invoices"],
    business_date_johannesburg: "2026-12-14",
    user_email: "admin-private@example.invalid",
    connected_context: { contact_email: "linked-private@example.invalid" },
    focused_record: {
      type: "lead",
      id: "lead-1",
      record: { id: "lead-1", business_name: "Example Prospect", contact_name: "Private Person" },
    },
    innerme_business_brain: { preferences: [{ value: "private preference" }] },
    leads: [{
      id: "lead-1",
      business_name: "Example Prospect",
      contact_name: "Private Person",
      email: "lead-private@example.invalid",
      phone: "+27000000000",
      notes: "Private free-form notes",
      status: "contacted",
      estimated_value: 2500,
    }],
    enquiries: [{
      id: "enquiry-1",
      name: "Private Enquirer",
      business_name: "Example Prospect",
      email: "enquirer-private@example.invalid",
      service: "Website",
      status: "new",
    }],
    email_messages: [{
      id: "email-1",
      from_name: "Private Sender",
      from_email: "sender-private@example.invalid",
      to_email: "recipient-private@example.invalid",
      subject: "Website proposal",
      text_body: "Private email body sentinel",
      lead_id: "lead-1",
    }],
  };

  const result = compactInnerMeContextForModel(source, { providerSafe: true });
  const serialized = JSON.stringify(result);
  assert(result.leads[0].business_name === "Example Prospect", "business identity needed for workspace decisions must remain");
  assert(result.leads[0].status === "contacted", "operational status must remain");
  assert(result.leads[0].estimated_value === 2500, "commercial value must remain");
  assert(!("contact_name" in result.leads[0]) && !("email" in result.leads[0]) && !("phone" in result.leads[0]), "lead contact identifiers must be excluded");
  assert(!("name" in result.enquiries[0]) && !("email" in result.enquiries[0]), "enquiry contact identifiers must be excluded");
  assert(!("from_name" in result.email_messages[0]) && !("from_email" in result.email_messages[0]) && !("to_email" in result.email_messages[0]), "email address and sender identifiers must be excluded");
  assert(!("text_body" in result.email_messages[0]), "email bodies must be absent unless explicitly authorised by the caller");
  assert(!("user_email" in result) && !("connected_context" in result) && !("innerme_business_brain" in result), "unreviewed context roots must be excluded");
  assert(!("generated_at" in result) && !("workspace_focused_record_lookup_status" in result) && !("workspace_loaded_collections" in result) && !("workspace_loaded_business_brain_collections" in result) && !("workspace_retrieval_plan" in result), "redundant internal request diagnostics must be excluded");
  assert(result.workspace_source_record_counts.leads === 1 && result.business_date_johannesburg === "2026-12-14" && result.query_failures[0] === "invoices", "source counts, business date and query failure signals needed for evidence quality must remain");
  assert(!("record" in result.focused_record), "unfiltered duplicate focused record must be excluded");
  for (const sentinel of ["admin-private@", "linked-private@", "lead-private@", "enquirer-private@", "sender-private@", "recipient-private@", "Private Person", "Private Sender", "Private email body sentinel"]) {
    assert(!serialized.includes(sentinel), "provider payload must not contain sentinel " + sentinel);
  }
  assert(source.leads[0].email === "lead-private@example.invalid", "source data must not be mutated");
});

Deno.test("provider-safe compaction permits only explicitly selected bounded email body excerpts", () => {
  const source = {
    email_messages: [{
      id: "email-1",
      subject: "Website proposal",
      from_email: "sender-private@example.invalid",
      text_body: "x".repeat(1500),
      lead_id: "lead-1",
    }],
  };
  const result = compactInnerMeContextForModel(source, {
    providerSafe: true,
    allowEmailBodies: true,
    emailBodyMaxChars: 1200,
  });
  assert(result.email_messages[0].text_body.length === 1200, "explicitly selected email excerpt must retain its bounded content");
  assert(!("from_email" in result.email_messages[0]), "explicit email-content retrieval must still exclude sender address");
});


Deno.test("explicit email-content requests can pass only an 800-character excerpt budget", () => {
  const source = { email_messages: [{ id: "email-1", text_body: "x".repeat(1500) }] };
  const result = compactInnerMeContextForModel(source, {
    providerSafe: true,
    allowEmailBodies: true,
    emailBodyMaxChars: 800,
  });
  assert(result.email_messages[0].text_body.length === 800, "explicit email excerpt must respect the tighter 800-character budget");
  assert(source.email_messages[0].text_body.length === 1500, "source email content must remain unchanged");
});


Deno.test("administrator chat transcript is restricted to four valid recent turns and 600 characters each", () => {
  const source = [
    { role: "user", content: "old turn" },
    { role: "system", content: "must not be forwarded" },
    { role: "assistant", content: "  " + "a".repeat(800) + "  " },
    { role: "user", content: "  follow-up   question  " },
    { role: "assistant", content: "answer" },
    { role: "user", content: "latest turn" },
  ];
  const result = compactInnerMeChatHistory(source);
  const serialized = JSON.stringify(result);

  assert(INNERME_CHAT_HISTORY_MAX_TURNS === 4, "history must retain at most four recent entries");
  assert(INNERME_CHAT_HISTORY_MAX_CHARS_PER_TURN === 600, "each history entry must be capped at 600 characters");
  assert(result.length === 4, "only the four most recent entries should be considered, with invalid entries discarded");
  assert(result[0].role === "assistant" && result[0].content.length === 600, "long assistant turns must be truncated to 600 characters");
  assert(result[1].content === "follow-up question", "transcript whitespace must be normalised");
  assert(result[3].content === "latest turn", "the latest valid turn must remain");
  assert(!serialized.includes("old turn") && !serialized.includes("must not be forwarded"), "older and non-conversational roles must not reach the provider");
  assert(source[2].content.length === 804, "transcript compaction must not mutate caller history");
  assert(compactInnerMeChatHistory([{ role: "user", content: { text: "not a string" } }]).length === 0, "non-string transcript values must be discarded");
  assert(compactInnerMeChatHistory([{ role: "system", content: "system prompt" }]).length === 0, "non-conversational roles must be discarded even inside the retained window");
});

Deno.test("administrator chat transcript rejects non-array history", () => {
  assert(compactInnerMeChatHistory(null).length === 0, "null history must produce an empty transcript");
  assert(compactInnerMeChatHistory({ role: "user", content: "not an array" }).length === 0, "non-array history must produce an empty transcript");
});


Deno.test("provider workspace omits transcript duplicated in Gemini conversation contents", () => {
  const source = {
    leads: [{ id: "lead-1", business_name: "Example Prospect" }],
    recent_history: [
      { role: "user", content: "What about this lead?" },
      { role: "assistant", content: "The lead is contacted." },
    ],
    workspace_source_record_counts: { leads: 1 },
  };
  const result = omitInnerMeDuplicatedChatHistory(source);
  const serialized = JSON.stringify(result);

  assert(!("recent_history" in result), "provider workspace must not repeat transcript turns already supplied as conversation contents");
  assert(result.leads[0].business_name === "Example Prospect", "workspace business evidence must remain");
  assert(result.workspace_source_record_counts.leads === 1, "workspace source counts must remain");
  assert(source.recent_history.length === 2, "the original progressive context must remain unchanged");
  assert(JSON.stringify(source.recent_history).includes("What about this lead?"), "retrieval context must retain its history for local planning");
  assert(!serialized.includes("What about this lead?"), "the duplicate transcript text must not be present in provider workspace JSON");
  assert(omitInnerMeDuplicatedChatHistory(null) === null, "null context must remain null");
});
