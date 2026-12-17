function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
}

function assertNotEquals(actual: unknown, unexpected: unknown) {
  if (actual === unexpected) throw new Error(`Did not expect ${String(unexpected)}`);
}

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const functionUrl = `${url.replace(/\/$/, "")}/functions/v1/funding-directory-poc`;

if (!url || !anonKey || !serviceKey) {
  throw new Error("Local Supabase gateway integration variables are missing.");
}

const serviceHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  "Content-Type": "application/json",
};

async function createAuthUser(email: string, password: string): Promise<string> {
  const response = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!response.ok) throw new Error(`Local Auth user creation failed: ${response.status}`);
  return (await response.json()).id as string;
}

async function signIn(email: string, password: string): Promise<string> {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`Local Auth sign-in failed: ${response.status}`);
  return (await response.json()).access_token as string;
}

async function insertFixture(table: string, row: Record<string, unknown>) {
  const response = await fetch(`${url}/rest/v1/${table}`, {
    method: "POST",
    headers: { ...serviceHeaders, Prefer: "return=minimal" },
    body: JSON.stringify(row),
  });
  if (!response.ok) throw new Error(`Local fixture insert failed for ${table}: ${response.status}`);
}

async function cleanupUser(id: string, permission: string) {
  await fetch(`${url}/rest/v1/rpc/funding_directory_test_set_membership_poc`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({ p_actor_id: id, p_permission: permission, p_active: false }),
  });
  await fetch(`${url}/rest/v1/admin_users?user_id=eq.${id}`, {
    method: "DELETE",
    headers: serviceHeaders,
  });
  await fetch(`${url}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: serviceHeaders,
  });
}

async function invoke(token: string | null, body?: Record<string, unknown>, method = "POST") {
  const headers = new Headers({ apikey: anonKey });
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (body) headers.set("Content-Type", "application/json");
  return await fetch(functionUrl, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

Deno.test("funding directory function is protected and reachable through the local Supabase gateway", async () => {
  const suffix = crypto.randomUUID();
  const editorEmail = `gateway-editor-${suffix}@example.test`;
  const outsiderEmail = `gateway-outsider-${suffix}@example.test`;
  const publisherEmail = `gateway-publisher-${suffix}@example.test`;
  const editorPassword = `Gateway-Editor-${suffix}-Aa9!`;
  const outsiderPassword = `Gateway-Outsider-${suffix}-Aa9!`;
  const publisherPassword = `Gateway-Publisher-${suffix}-Aa9!`;
  let editorId = "";
  let outsiderId = "";
  let publisherId = "";

  try {
    editorId = await createAuthUser(editorEmail, editorPassword);
    outsiderId = await createAuthUser(outsiderEmail, outsiderPassword);
    publisherId = await createAuthUser(publisherEmail, publisherPassword);
    const editorToken = await signIn(editorEmail, editorPassword);
    const outsiderToken = await signIn(outsiderEmail, outsiderPassword);
    const publisherToken = await signIn(publisherEmail, publisherPassword);

    await insertFixture("admin_users", { user_id: editorId, full_name: "Synthetic Integration Editor", role: "team_member", active: true });
    const membershipGrant = await fetch(`${url}/rest/v1/rpc/funding_directory_test_set_membership_poc`, {
      method: "POST",
      headers: serviceHeaders,
      body: JSON.stringify({ p_actor_id: editorId, p_permission: "editor", p_active: true }),
    });
    if (!membershipGrant.ok) throw new Error(`Private membership fixture grant failed: ${membershipGrant.status}`);

    await insertFixture("admin_users", { user_id: publisherId, full_name: "Synthetic Integration Publisher", role: "team_member", active: true });
    const publisherGrant = await fetch(`${url}/rest/v1/rpc/funding_directory_test_set_membership_poc`, {
      method: "POST",
      headers: serviceHeaders,
      body: JSON.stringify({ p_actor_id: publisherId, p_permission: "publisher", p_active: true }),
    });
    if (!publisherGrant.ok) throw new Error(`Private publisher fixture grant failed: ${publisherGrant.status}`);

    // Reassign only these synthetic follow-up parents to the Auth-created
    // editor used in this gateway test. The helper is service-role-only and
    // exists only in the disposable fixture.
    for (const parentRevisionId of [
      "30000000-0000-4000-8000-000000000007",
      "30000000-0000-4000-8000-000000000013",
    ]) {
      const assignParent = await fetch(`${url}/rest/v1/rpc/funding_directory_test_assign_revision_editor_poc`, {
        method: "POST",
        headers: serviceHeaders,
        body: JSON.stringify({ p_revision_id: parentRevisionId, p_editor_id: editorId }),
      });
      if (!assignParent.ok) throw new Error(`Synthetic parent editor assignment failed: ${assignParent.status}`);
    }

    // A malformed token must not reach a successful handler response.
    const malformedToken = await invoke("not-a-valid-jwt", { action: "editor-check" });
    assertNotEquals(malformedToken.status, 200);

    // A valid Auth JWT with the correct feature permission is accepted.
    const allowed = await invoke(editorToken, {
      action: "editor-check",
      actor_id: outsiderId,
    });
    const allowedBodyText = await allowed.text();
    if (allowed.status !== 200) {
      throw new Error(`Expected gateway HTTP 200 for active editor, received ${allowed.status}: ${allowedBodyText}`);
    }
    const allowedBody = JSON.parse(allowedBodyText);
    assertEquals(allowedBody.ok, true);
    assertEquals(allowedBody.actor_id, editorId);
    assertEquals(allowedBody.actor_id === outsiderId, false);

    // Draft mutations cross the real gateway with a verified Auth user.
    const draftFields = {
      funder_name: "Synthetic Gateway Funder",
      funder_website: "https://example.invalid",
      programme_name: "Synthetic Gateway Draft",
      summary: "Draft created through the local authenticated gateway.",
      instrument_type: "grant",
      geographic_scope: ["national"],
      opportunity_status: "unconfirmed",
      official_programme_url: "https://example.invalid/gateway-draft",
      last_verified_at: "2026-12-15T10:00:00.000Z",
      private_notes: "Private gateway test note.",
      source_evidence: { source: "synthetic-gateway-test" },
    };
    const createDraftResponse = await invoke(editorToken, {
      action: "create-draft",
      programme_id: "20000000-0000-4000-8000-000000000003",
      ...draftFields,
      actor_id: outsiderId,
    });
    const createDraftText = await createDraftResponse.text();
    if (createDraftResponse.status !== 200) {
      throw new Error(`Expected draft creation HTTP 200, received ${createDraftResponse.status}: ${createDraftText}`);
    }
    const createdDraft = JSON.parse(createDraftText);
    assertEquals(createdDraft.actor_id, editorId);
    assertEquals(createdDraft.status, "draft");
    assertEquals(typeof createdDraft.revision_id, "string");

    const updateDraftResponse = await invoke(editorToken, {
      action: "update-draft",
      revision_id: createdDraft.revision_id,
      ...draftFields,
      programme_name: "Synthetic Gateway Draft Updated",
      actor_id: outsiderId,
    });
    const updateDraft = await updateDraftResponse.json();
    assertEquals(updateDraftResponse.status, 200);
    assertEquals(updateDraft.actor_id, editorId);
    assertEquals(updateDraft.revision_id, createdDraft.revision_id);
    assertEquals(updateDraft.status, "draft");

    const submitDraftResponse = await invoke(editorToken, {
      action: "submit-revision",
      revision_id: createdDraft.revision_id,
      editor_id: outsiderId,
    });
    const submittedDraft = await submitDraftResponse.json();
    assertEquals(submitDraftResponse.status, 200);
    assertEquals(submittedDraft.actor_id, editorId);
    assertEquals(submittedDraft.revision_id, createdDraft.revision_id);
    assertEquals(submittedDraft.status, "pending_review");

    // Independent publisher review decisions are exposed through the verified gateway.
    const rejectThroughGateway = await invoke(publisherToken, {
      action: "review-revision",
      revision_id: "30000000-0000-4000-8000-000000000006",
      decision: "rejected",
      reviewer_notes: "The official source does not substantiate the claimed grant amount.",
      reviewer_id: outsiderId,
    });
    const rejectedPayload = await rejectThroughGateway.json();
    assertEquals(rejectThroughGateway.status, 200);
    assertEquals(rejectedPayload.actor_id, publisherId);
    assertEquals(rejectedPayload.revision_id, "30000000-0000-4000-8000-000000000006");
    assertEquals(rejectedPayload.status, "rejected");

    const changesThroughGateway = await invoke(publisherToken, {
      action: "review-revision",
      revision_id: "30000000-0000-4000-8000-000000000007",
      decision: "changes_requested",
      reviewer_notes: "Clarify the geographic scope and refresh the official source link.",
      reviewer_id: outsiderId,
    });
    const changesPayload = await changesThroughGateway.json();
    assertEquals(changesThroughGateway.status, 200);
    assertEquals(changesPayload.actor_id, publisherId);
    assertEquals(changesPayload.revision_id, "30000000-0000-4000-8000-000000000007");
    assertEquals(changesPayload.status, "changes_requested");

    const secondChangesThroughGateway = await invoke(publisherToken, {
      action: "review-revision",
      revision_id: "30000000-0000-4000-8000-000000000013",
      decision: "changes_requested",
      reviewer_notes: "Provide a more specific programme eligibility statement.",
    });
    assertEquals(secondChangesThroughGateway.status, 200);

    // Two separate parent revisions for one programme are converted to drafts
    // concurrently. The programme row lock must allocate distinct revision numbers.
    const [followupA, followupB] = await Promise.all([
      invoke(editorToken, {
        action: "create-followup-revision",
        parent_revision_id: "30000000-0000-4000-8000-000000000007",
        actor_id: outsiderId,
      }),
      invoke(editorToken, {
        action: "create-followup-revision",
        parent_revision_id: "30000000-0000-4000-8000-000000000013",
        actor_id: outsiderId,
      }),
    ]);
    const [followupPayloadA, followupPayloadB] = await Promise.all([
      followupA.json(),
      followupB.json(),
    ]);
    assertEquals(followupA.status, 200);
    assertEquals(followupB.status, 200);
    assertEquals(followupPayloadA.actor_id, editorId);
    assertEquals(followupPayloadB.actor_id, editorId);
    assertEquals(followupPayloadA.status, "draft");
    assertEquals(followupPayloadB.status, "draft");
    assertNotEquals(followupPayloadA.revision_id, followupPayloadB.revision_id);

    const revisionSnapshotResponse = await fetch(
      url + "/rest/v1/rpc/funding_directory_test_revision_snapshot_poc",
      {
        method: "POST",
        headers: serviceHeaders,
        body: JSON.stringify({ p_programme_id: "20000000-0000-4000-8000-000000000006" }),
      },
    );
    if (!revisionSnapshotResponse.ok) throw new Error("Revision snapshot test helper failed: " + revisionSnapshotResponse.status);
    const revisionSnapshot = await revisionSnapshotResponse.json();
    const followupRows = revisionSnapshot.filter((row: Record<string, unknown>) =>
      row.supersedes_revision_id === "30000000-0000-4000-8000-000000000007" ||
      row.supersedes_revision_id === "30000000-0000-4000-8000-000000000013"
    );
    assertEquals(followupRows.length, 2);
    const allocatedNumbers = followupRows.map((row: Record<string, unknown>) => row.revision_number).sort();
    assertEquals(allocatedNumbers[0], 3);
    assertEquals(allocatedNumbers[1], 4);
    const followupFromFirstParent = followupRows.find((row: Record<string, unknown>) =>
      row.supersedes_revision_id === "30000000-0000-4000-8000-000000000007"
    );
    const followupFromSecondParent = followupRows.find((row: Record<string, unknown>) =>
      row.supersedes_revision_id === "30000000-0000-4000-8000-000000000013"
    );
    assertEquals(followupFromFirstParent?.revision_id, followupPayloadA.revision_id);
    assertEquals(followupFromSecondParent?.revision_id, followupPayloadB.revision_id);

    const duplicateFollowup = await invoke(editorToken, {
      action: "create-followup-revision",
      parent_revision_id: "30000000-0000-4000-8000-000000000007",
    });
    assertEquals(duplicateFollowup.status, 409);

    const blankReviewReason = await invoke(publisherToken, {
      action: "review-revision",
      revision_id: "30000000-0000-4000-8000-000000000008",
      decision: "rejected",
      reviewer_notes: "   ",
    });
    assertEquals(blankReviewReason.status, 400);

    const reviewNotVisible = await fetch(
      url + "/rest/v1/funding_programmes_publisher_poc?programme_id=in.(20000000-0000-4000-8000-000000000005,20000000-0000-4000-8000-000000000006)&select=programme_id",
      { headers: { apikey: anonKey } },
    );
    if (!reviewNotVisible.ok) throw new Error("Reviewed non-published programme read failed: " + reviewNotVisible.status);
    assertEquals((await reviewNotVisible.json()).length, 0);

    // An editor without publisher permission cannot pass the publisher check.
    const wrongPermission = await invoke(editorToken, { action: "publisher-check" });
    assertEquals(wrongPermission.status, 403);

    // Two simultaneous requests target the same pending revision. The database
    // row lock must serialize them: one publishes, the other sees published state.
    const publishRequest = () => invoke(publisherToken, {
      action: "publish-revision",
      revision_id: "30000000-0000-4000-8000-000000000001",
      reviewer_notes: "Verified synthetic source evidence through gateway test.",
      reviewer_id: outsiderId,
    });
    const [publishA, publishB] = await Promise.all([publishRequest(), publishRequest()]);
    const [publishTextA, publishTextB] = await Promise.all([publishA.text(), publishB.text()]);
    const outcomes = [
      { status: publishA.status, body: publishTextA },
      { status: publishB.status, body: publishTextB },
    ];
    assertEquals(outcomes.filter((item) => item.status === 200).length, 1);
    assertEquals(outcomes.filter((item) => item.status === 409).length, 1);
    const published = JSON.parse(outcomes.find((item) => item.status === 200)!.body);
    assertEquals(published.actor_id, publisherId);
    assertEquals(published.revision_id, "30000000-0000-4000-8000-000000000001");

    const publicRecord = await fetch(
      `${url}/rest/v1/funding_programmes_publisher_poc?programme_id=eq.20000000-0000-4000-8000-000000000001&select=programme_name,publication_status`,
      { headers: { apikey: anonKey } },
    );
    if (!publicRecord.ok) throw new Error(`Public programme read failed: ${publicRecord.status}`);
    const publicRows = await publicRecord.json();
    assertEquals(publicRows.length, 1);
    assertEquals(publicRows[0].programme_name, "Synthetic Growth Grant");
    assertEquals(publicRows[0].publication_status, "published");

    const publishForWithdrawal = await invoke(publisherToken, {
      action: "publish-revision",
      revision_id: "30000000-0000-4000-8000-000000000015",
      reviewer_notes: "Publish the dedicated synthetic programme before withdrawal.",
    });
    const publishedForWithdrawal = await publishForWithdrawal.json();
    assertEquals(publishForWithdrawal.status, 200);
    assertEquals(publishedForWithdrawal.status, "published");

    const withdrawPublished = await invoke(publisherToken, {
      action: "withdraw-programme",
      revision_id: "30000000-0000-4000-8000-000000000015",
      withdrawal_reason: "The official funder confirmed this programme is discontinued.",
      publisher_id: outsiderId,
    });
    const withdrawPayload = await withdrawPublished.json();
    assertEquals(withdrawPublished.status, 200);
    assertEquals(withdrawPayload.actor_id, publisherId);
    assertEquals(withdrawPayload.revision_id, "30000000-0000-4000-8000-000000000015");
    assertEquals(withdrawPayload.status, "withdrawn");

    const withdrawnPublicRecord = await fetch(
      url + "/rest/v1/funding_programmes_publisher_poc?programme_id=eq.20000000-0000-4000-8000-000000000013&select=programme_id",
      { headers: { apikey: anonKey } },
    );
    if (!withdrawnPublicRecord.ok) throw new Error("Withdrawn programme read failed: " + withdrawnPublicRecord.status);
    assertEquals((await withdrawnPublicRecord.json()).length, 0);

    const repeatedWithdrawal = await invoke(publisherToken, {
      action: "withdraw-programme",
      revision_id: "30000000-0000-4000-8000-000000000015",
      withdrawal_reason: "Repeated withdrawal should not create another audit event.",
    });
    assertEquals(repeatedWithdrawal.status, 409);

    // Publication and withdrawal contend on the same programme lock. Publication
    // must succeed; withdrawal either waits and succeeds, or runs first and is
    // rejected because a pending revision is not yet withdrawable.
    const [racePublish, raceWithdraw] = await Promise.all([
      invoke(publisherToken, {
        action: "publish-revision",
        revision_id: "30000000-0000-4000-8000-000000000014",
        reviewer_notes: "Approved for the publication/withdrawal race test.",
      }),
      invoke(publisherToken, {
        action: "withdraw-programme",
        revision_id: "30000000-0000-4000-8000-000000000014",
        withdrawal_reason: "Concurrent withdrawal race test.",
      }),
    ]);
    assertEquals(racePublish.status, 200);
    assertEquals(raceWithdraw.status === 200 || raceWithdraw.status === 409, true);

    const racePublicRecord = await fetch(
      url + "/rest/v1/funding_programmes_publisher_poc?programme_id=eq.20000000-0000-4000-8000-000000000012&select=programme_id",
      { headers: { apikey: anonKey } },
    );
    if (!racePublicRecord.ok) throw new Error("Publication/withdrawal race read failed: " + racePublicRecord.status);
    const raceRows = await racePublicRecord.json();
    assertEquals(raceRows.length, raceWithdraw.status === 200 ? 0 : 1);



    // Race a publisher revocation against a second pending publication. The
    // test helper updates the private membership row, then exposes an advisory
    // lock probe while its transaction remains open. Publication must wait and
    // then deny after the revocation commits.
    const revokePromise = fetch(`${url}/rest/v1/rpc/funding_directory_test_revoke_membership_poc`, {
      method: "POST",
      headers: serviceHeaders,
      body: JSON.stringify({ p_actor_id: publisherId, p_permission: "publisher" }),
    });
    let revocationUpdateHeld = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      const probe = await fetch(`${url}/rest/v1/rpc/funding_directory_test_revoke_lock_held_poc`, {
        method: "POST",
        headers: serviceHeaders,
        body: JSON.stringify({}),
      });
      if (!probe.ok) throw new Error(`Revocation lock probe failed: ${probe.status}`);
      if (await probe.json() === true) {
        revocationUpdateHeld = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!revocationUpdateHeld) {
      await revokePromise;
      throw new Error("Membership revocation transaction did not expose its post-update lock in time.");
    }

    const revokedPublisherAttempt = await invoke(publisherToken, {
      action: "publish-revision",
      revision_id: "30000000-0000-4000-8000-000000000005",
      reviewer_notes: "This must be denied after permission revocation.",
    });
    assertEquals(revokedPublisherAttempt.status, 403);
    const revokeResponse = await revokePromise;
    if (!revokeResponse.ok) throw new Error(`Membership revocation helper failed: ${revokeResponse.status}`);

    const withheldRecord = await fetch(
      `${url}/rest/v1/funding_programmes_publisher_poc?revision_id=eq.30000000-0000-4000-8000-000000000005&select=revision_id`,
      { headers: { apikey: anonKey } },
    );
    if (!withheldRecord.ok) throw new Error(`Withheld programme read failed: ${withheldRecord.status}`);
    assertEquals((await withheldRecord.json()).length, 0);

    // A valid Auth user without administrator and feature membership is denied.
    const nonAdmin = await invoke(outsiderToken, { action: "editor-check" });
    assertEquals(nonAdmin.status, 403);

    const unsupportedAction = await invoke(editorToken, { action: "unknown-action" });
    assertEquals(unsupportedAction.status, 400);

    const unsupportedMethod = await invoke(editorToken, undefined, "GET");
    assertEquals(unsupportedMethod.status, 405);
  } finally {
    if (editorId) await cleanupUser(editorId, "editor");
    if (publisherId) await cleanupUser(publisherId, "publisher");
    if (outsiderId) await cleanupUser(outsiderId, "editor");
  }
});
