"use strict";
const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");
const root=path.resolve(__dirname,"..");const read=(f)=>fs.readFileSync(path.join(root,f),"utf8");
const migration=read("supabase/migrations/20261218195000_harden_business_assessment_rate_limit.sql");const scopes=read("supabase/migrations/20261218103000_newsletter_rate_limit_scopes.sql");
test("forward rate-limit hardening preserves all six scopes and service-role-only execution",()=>{
 for(const s of ["assessment_ip","contact_ip","contact_email","testimonial_ip","newsletter_ip","newsletter_email"]){assert.match(migration,new RegExp("'" + s + "'"));assert.match(scopes,new RegExp("'" + s + "'"));}
 for(const x of ["p_scope is null","p_identifier_hash is null","p_max_attempts is null","p_window_seconds is null"]){assert.ok(migration.toLowerCase().includes(x));}
 assert.match(migration,/interval '8 days'/i);assert.match(migration,/security invoker/i);assert.match(migration,/set search_path = ''/i);
 assert.match(migration,/revoke all[\s\S]*from public, anon, authenticated/i);assert.match(migration,/grant execute[\s\S]*to service_role/i);assert.doesNotMatch(migration,/security definer/i);
});
test("BOF admin conversion UI and RPC agree on reviewed match IDs",()=>{
 const ui=read("admin-dashboard/business-assessments.js");const sql=read("supabase/migrations/20261218193000_bof_conversion_relationship_integrity.sql");
 assert.match(ui,/p_confirmed_match_ids:\\s*reviewedMatchIds/);assert.match(sql,/p_confirmed_match_ids uuid\\[\\] default null/i);assert.match(sql,/'status', 'review_required'/);assert.match(sql,/'status', 'relationship_conflict'/);assert.match(sql,/if p_action is null or p_action not in/i);
});
