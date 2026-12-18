"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const migration = fs.readFileSync(
    path.join(root, "supabase", "migrations", "20261126181839_business_assessment_lead_conversion.sql"),
    "utf8"
);
const sqlTest = fs.readFileSync(
    path.join(root, "supabase", "tests", "business-assessment-conversion.test.sql"),
    "utf8"
);
const concurrencyTest = fs.readFileSync(
    path.join(root, "scripts", "bof-lead-conversion-concurrency.test.sh"),
    "utf8"
);
const integrityMigration = fs.readFileSync(
    path.join(root, "supabase", "migrations", "20261218193000_bof_conversion_relationship_integrity.sql"),
    "utf8"
);
const adminScript = fs.readFileSync(
    path.join(root, "admin-dashboard", "business-assessments.js"),
    "utf8"
);

assert.match(migration, /create or replace function public\.convert_business_assessment_to_lead/i);
assert.match(migration, /security definer/i);
assert.match(migration, /set search_path = ''/i);
assert.match(migration, /public\.is_swayphics_admin\(\)/i);
assert.match(migration, /revoke all on function public\.convert_business_assessment_to_lead[\s\S]*from public, anon, authenticated/i);
assert.match(migration, /grant execute on function public\.convert_business_assessment_to_lead[\s\S]*to authenticated/i);

assert.match(migration, /'preview', 'link_existing', 'create_new'/,
    "The conversion RPC must expose only its three supported actions");
assert.match(migration, /'possible_matches'/,
    "The RPC must return possible matches for administrator review");
assert.match(migration, /'matching_reasons'/,
    "The match result must show why a lead was suggested");
assert.match(migration, /'status', 'linked_existing'/,
    "Existing leads must be linkable explicitly");
assert.match(migration, /'status', 'created'/,
    "A separate new lead must be creatable explicitly");
assert.match(migration, /'Business Opportunity Finder'/,
    "New leads must have the correct source");
assert.match(migration, /'new'/,
    "New leads must start at the New stage");
assert.match(migration, /'converted'/,
    "The linked website enquiry must use its supported converted status");
assert.match(integrityMigration, /p_confirmed_match_ids uuid\[\] default null/i,
    "Separate-lead creation must include the administrator-reviewed match snapshot");
assert.match(integrityMigration, /'status', 'review_required'/,
    "A changed match set must block creation and require a fresh review");
assert.match(migration, /p_confirm_create_new is not true/,
    "Creating a separate lead must require an explicit confirmation");
assert.match(migration, /p_existing_lead_id/,
    "Linking an existing lead must require an explicit selected lead");
assert.match(migration, /pg_advisory_xact_lock/,
    "Concurrent conversions sharing identifiers must be serialized");
assert.match(migration, /lead_status_preserved/,
    "Linking an existing lead must report that its stage is preserved");
assert.match(migration, /lead_source_preserved/,
    "Linking an existing lead must report that its source is preserved");

assert.match(integrityMigration, /'relationship_conflict'/,
    "An inconsistent assessment/enquiry lead relationship must be surfaced as a conflict");
assert.match(integrityMigration, /v_enquiry\.converted_lead_id is distinct from v_assessment\.lead_id/i,
    "An already-linked assessment must verify that its enquiry points to the same lead");
assert.match(integrityMigration, /if v_assessment\.lead_id is not null then[\s\S]*?if v_enquiry\.converted_lead_id is distinct from v_assessment\.lead_id/i,
    "Relationship consistency must be checked before returning already_converted");
assert.match(integrityMigration, /assessment_lead_id[\s\S]*enquiry_lead_id/,
    "Conflict responses must expose both lead references for administrator investigation");

const insertBlock = migration.match(/insert into public\.leads\s*\(([\s\S]*?)\)\s*values/i);
assert.ok(insertBlock, "The migration must contain a dedicated new-lead insert");
assert.doesNotMatch(insertBlock[1], /last_contacted_at|contacted_manually_at/i,
    "Creating an assessment lead must not write a contacted timestamp");
assert.match(insertBlock[1], /assigned_to/i,
    "The new lead must be assigned to the administrator completing the conversion");

assert.doesNotMatch(migration, /update public\.leads\s+set/i,
    "Linking an existing lead must not overwrite its details, source or status");
assert.match(migration, /update public\.business_assessments[\s\S]*lead_id = v_existing_lead\.id/i,
    "Linking an existing lead must link the assessment record");
assert.match(migration, /update public\.website_enquiries[\s\S]*converted_lead_id = v_existing_lead\.id/i,
    "Linking an existing lead must link the enquiry record");

assert.match(adminScript, /convert_business_assessment_to_lead/,
    "The assessment viewer must call the dedicated conversion RPC");
assert.match(adminScript, /p_action: "preview"/,
    "The viewer must check for matches before conversion");
assert.match(adminScript, /p_action: "link_existing"/,
    "The viewer must support explicit linking to an existing lead");
assert.match(adminScript, /p_confirmed_match_ids: reviewedMatchIds/,
    "The UI must send the exact match identifiers shown in the reviewed preview");
assert.match(adminScript, /result\.status === "review_required"/,
    "The UI must surface stale-match review responses");
assert.match(adminScript, /if \(!isStaleReview\) status\.textContent/,
    "The refreshed match list must not overwrite the stale-review warning");
assert.match(adminScript, /p_action: "create_new"/,
    "The viewer must support explicit new-lead creation");
assert.match(adminScript, /window\.confirm/,
    "Potential duplicates and lead conversion must be explicitly confirmed");
assert.match(adminScript, /last-contacted timestamp/,
    "The conversion interface must explain the no-false-contact rule");

assert.match(integrityMigration, /v_business_name := coalesce\([\s\S]*?p_business_name_override[\s\S]*?v_original_business_name/i,
    "An explicit administrator correction must take precedence over the submitted business name");
assert.match(integrityMigration, /Respondent-provided business name \(before administrator correction\)/,
    "The original respondent-provided name must be retained when corrected");
assert.match(adminScript, /businessNameInput\.value = businessName/,
    "The CRM business-name field must be prefilled but editable for correction");

const databasePlan = sqlTest.match(/plan\((\d+)\)/);
assert.ok(databasePlan && Number(databasePlan[1]) >= 30,
    "Database integration plan must include stale-preview and subsequent security assertions");
assert.match(sqlTest, /'review_required'/,
    "Database integration tests must cover a newly appeared match");
assert.match(sqlTest, /forced BOF enquiry update failure/,
    "Database integration tests must inject a downstream failure and verify rollback");
assert.match(concurrencyTest, /PGAPPNAME=bof-concurrency-b/,
    "Concurrency coverage must use a separate PostgreSQL session");
assert.match(concurrencyTest, /wait_event='advisory'/,
    "Concurrency coverage must prove that the second session waits on the advisory lock");
assert.match(concurrencyTest, /review_required/,
    "A concurrent stale preview must be rejected after the first conversion commits");

console.log("Business Opportunity Finder lead conversion contract tests passed.");
