"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const migration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261217182000_enforce_aal2_admin_authorization.sql"),
  "utf8"
);

test("shared administrator and owner helpers require a JWT AAL2 claim", () => {
  const adminStart = migration.indexOf("create or replace function public.is_swayphics_admin()");
  const ownerStart = migration.indexOf("create or replace function public.is_swayphics_owner()");
  assert.ok(adminStart >= 0 && ownerStart > adminStart);

  const adminDefinition = migration.slice(adminStart, ownerStart);
  const ownerDefinition = migration.slice(ownerStart);

  for (const definition of [adminDefinition, ownerDefinition]) {
    assert.match(definition, /language sql/i);
    assert.match(definition, /stable/i);
    assert.match(definition, /security definer/i);
    assert.match(definition, /set search_path = ''/i);
    assert.match(definition, /auth\.uid\(\)\s+is\s+not\s+null/i);
    assert.match(definition, /auth\.jwt\(\)\s*->>\s*'aal'\)\s*=\s*'aal2'/i);
    assert.match(definition, /coalesce\([\s\S]*false\s*\)/i);
  }

  assert.match(adminDefinition, /from public\.admin_users/i);
  assert.match(adminDefinition, /active = true/i);
  assert.match(ownerDefinition, /from public\.admin_users au/i);
  assert.match(ownerDefinition, /au\.active is true/i);
  assert.match(ownerDefinition, /au\.role = 'owner'/i);
});

test("admin due-notification RPC delegates authorization to the AAL2 helper", () => {
  const start = migration.indexOf(
    "create or replace function public.generate_admin_due_notifications()"
  );
  assert.ok(start >= 0, "missing replacement admin notification function");
  const end = migration.indexOf(
    "-- These five InnerMe policies",
    start
  );
  const definition = migration.slice(start, end);

  assert.match(definition, /security definer/i);
  assert.match(definition, /set search_path = ''/i);
  assert.match(definition, /auth\.uid\(\)\s+is\s+null/i);
  assert.match(definition, /not public\.is_swayphics_admin\(\)/i);
  assert.doesNotMatch(definition, /from public\.admin_users/i);
  assert.match(definition, /innerme_private\.generate_admin_due_notifications_internal\(\)/i);
});

test("all five InnerMe admin policies use the shared AAL2-gated helper", () => {
  const policies = [
    {
      table: "innerme_agents",
      name: "Swayphics admins can manage InnerMe agents"
    },
    {
      table: "innerme_decisions",
      name: "Swayphics admins can manage InnerMe decisions"
    },
    {
      table: "innerme_insights",
      name: "Swayphics admins can manage InnerMe insights"
    },
    {
      table: "innerme_playbooks",
      name: "Swayphics admins can manage InnerMe playbooks"
    },
    {
      table: "innerme_preferences",
      name: "Swayphics admins can manage InnerMe preferences"
    }
  ];

  for (const item of policies) {
    assert.ok(
      migration.includes('drop policy if exists "' + item.name + '"') &&
      migration.includes("on public." + item.table),
      "missing policy replacement for " + item.table
    );

    const createStart = migration.indexOf('create policy "' + item.name + '"');
    assert.ok(createStart >= 0, "missing CREATE POLICY for " + item.table);

    const nextPolicy = migration.indexOf("\ndrop policy if exists", createStart + 1);
    const definition = migration.slice(createStart, nextPolicy < 0 ? undefined : nextPolicy);

    assert.ok(definition.includes("on public." + item.table));
    assert.match(definition, /for all\s+to authenticated/i);
    assert.match(definition, /using \(public\.is_swayphics_admin\(\)\)/i);
    assert.match(definition, /with check \(public\.is_swayphics_admin\(\)\)/i);
  }
});

test("migration does not add public execution grants to the shared helpers", () => {
  assert.doesNotMatch(migration, /grant execute on function public\.is_swayphics_(admin|owner)\(\)[\s\S]*to (?:anon|public)/i);
});

console.log("Admin AAL2 database authorization contract tests passed.");
