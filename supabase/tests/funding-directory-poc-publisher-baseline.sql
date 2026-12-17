-- Controlled publisher workflow POC.
-- DISPOSABLE LOCAL SUPABASE ONLY. Never apply to a hosted project.
-- Synthetic identities and programme facts only. No production objects are altered.

begin;

create schema funding_publisher_private;

-- Synthetic administrator registry fixture used by the local Edge Function POC.
create table public.admin_users (
  user_id uuid primary key,
  full_name text not null,
  email text,
  role text not null default 'team_member' check (role in ('owner', 'team_member')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from public, anon, authenticated;
grant select on public.admin_users to service_role;

create table funding_publisher_private.programmes (
  id uuid primary key,
  internal_notes text not null
);

create table funding_publisher_private.programme_revisions (
  id uuid primary key,
  programme_id uuid not null references funding_publisher_private.programmes(id),
  revision_number integer not null check (revision_number > 0),
  submitted_by uuid not null,
  status text not null check (status in ('draft','pending_review','published','rejected','changes_requested','withdrawn')),
  funder_name text not null,
  funder_website text not null,
  programme_name text not null,
  summary text not null,
  instrument_type text not null,
  geographic_scope text[] not null,
  opportunity_status text not null,
  official_programme_url text not null,
  last_verified_at timestamptz not null,
  private_notes text not null,
  source_evidence jsonb not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  submitted_at timestamptz,
  supersedes_revision_id uuid unique references funding_publisher_private.programme_revisions(id),
  withdrawn_by uuid,
  withdrawn_at timestamptz,
  withdrawal_reason text,
  unique (programme_id, revision_number)
);

create table funding_publisher_private.review_decisions (
  id uuid primary key,
  revision_id uuid not null references funding_publisher_private.programme_revisions(id),
  reviewer_id uuid not null,
  decision text not null check (decision in ('approved','rejected','changes_requested')),
  reviewer_notes text not null,
  decided_at timestamptz not null default now(),
  unique (revision_id)
);

create table funding_publisher_private.publication_audit (
  id uuid primary key,
  revision_id uuid not null references funding_publisher_private.programme_revisions(id),
  programme_id uuid not null,
  actor_id uuid not null,
  action text not null check (action in (
    'draft_created','draft_updated','submitted','published',
    'rejected','changes_requested','revision_created','withdrawn'
  )),
  created_at timestamptz not null default now()
);

create table public.funding_programmes_publisher_poc (
  programme_id uuid primary key,
  revision_id uuid not null unique,
  funder_name text not null,
  funder_website text not null,
  programme_name text not null,
  summary text not null,
  instrument_type text not null,
  geographic_scope text[] not null,
  opportunity_status text not null,
  official_programme_url text not null,
  last_verified_at timestamptz not null,
  publication_status text not null check (publication_status = 'published')
);

alter table funding_publisher_private.programmes enable row level security;
alter table funding_publisher_private.programme_revisions enable row level security;
alter table funding_publisher_private.review_decisions enable row level security;
alter table funding_publisher_private.publication_audit enable row level security;
alter table public.funding_programmes_publisher_poc enable row level security;

revoke all on schema funding_publisher_private from public, anon, authenticated;
revoke all on all tables in schema funding_publisher_private from public, anon, authenticated;
grant usage on schema funding_publisher_private to service_role;
grant all on all tables in schema funding_publisher_private to service_role;
-- Review decisions and audit rows are append-only, including for the trusted role.
revoke update, delete on funding_publisher_private.review_decisions from service_role;
revoke update, delete on funding_publisher_private.publication_audit from service_role;

revoke all on public.funding_programmes_publisher_poc from public, anon, authenticated;
grant select on public.funding_programmes_publisher_poc to anon, authenticated;
grant all on public.funding_programmes_publisher_poc to service_role;

create policy funding_publisher_poc_public_read
on public.funding_programmes_publisher_poc
for select to anon, authenticated
using (publication_status = 'published');


-- Shared editor check. Membership is intentionally resolved only at execution
-- time because the private membership fixture is installed immediately after
-- this publisher fixture in the disposable local workflow.
create function funding_publisher_private.assert_active_editor(p_editor_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform 1
  from public.admin_users
  where user_id = p_editor_id
    and active = true
    and role in ('owner', 'team_member')
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Editor is not an active administrator';
  end if;

  perform 1
  from funding_membership_private_poc.memberships
  where user_id = p_editor_id
    and permission = 'editor'
    and active = true
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Editor is not active';
  end if;
end;
$function$;

revoke all on function funding_publisher_private.assert_active_editor(uuid)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.assert_active_editor(uuid)
  to service_role;


create function funding_publisher_private.assert_active_publisher(p_publisher_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform 1
  from public.admin_users
  where user_id = p_publisher_id
    and active = true
    and role in ('owner', 'team_member')
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Reviewer is not an active administrator';
  end if;

  perform 1
  from funding_membership_private_poc.memberships
  where user_id = p_publisher_id
    and permission = 'publisher'
    and active = true
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Reviewer is not an active publisher';
  end if;
end;
$function$;

revoke all on function funding_publisher_private.assert_active_publisher(uuid)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.assert_active_publisher(uuid)
  to service_role;

create function funding_publisher_private.review_revision(
  p_revision_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_reviewer_notes text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_revision funding_publisher_private.programme_revisions%rowtype;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  if p_decision is null or p_decision not in ('rejected', 'changes_requested') then
    raise exception using errcode = '22023', message = 'Unsupported review decision';
  end if;
  if p_reviewer_notes is null or pg_catalog.length(pg_catalog.btrim(p_reviewer_notes)) = 0 then
    raise exception using errcode = '22023', message = 'A non-empty private review reason is required';
  end if;
  if pg_catalog.length(p_reviewer_notes) > 1000 then
    raise exception using errcode = '22023', message = 'Review reason must be no more than 1,000 characters';
  end if;

  select *
  into v_revision
  from funding_publisher_private.programme_revisions
  where id = p_revision_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;
  if v_revision.status <> 'pending_review' then
    raise exception using errcode = 'P0001', message = 'Revision is not pending review';
  end if;
  if v_revision.submitted_by = p_reviewer_id then
    raise exception using errcode = '42501', message = 'Submitter cannot review own revision';
  end if;

  -- Lock the submitting editor's current access and the reviewer's current
  -- access inside this transaction. Concurrent revocation waits for commit.
  perform funding_publisher_private.assert_active_editor(v_revision.submitted_by);
  perform funding_publisher_private.assert_active_publisher(p_reviewer_id);

  insert into funding_publisher_private.review_decisions
    (id, revision_id, reviewer_id, decision, reviewer_notes)
  values
    (pg_catalog.gen_random_uuid(), v_revision.id, p_reviewer_id,
     p_decision, pg_catalog.btrim(p_reviewer_notes));

  update funding_publisher_private.programme_revisions
  set status = p_decision,
      reviewed_by = p_reviewer_id,
      reviewed_at = pg_catalog.now()
  where id = v_revision.id;

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (pg_catalog.gen_random_uuid(), v_revision.id, v_revision.programme_id,
     p_reviewer_id, p_decision);

  return v_revision.id;
end;
$function$;

revoke all on function funding_publisher_private.review_revision(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.review_revision(uuid,uuid,text,text)
  to service_role;


create function funding_publisher_private.create_followup_revision(
  p_parent_revision_id uuid,
  p_editor_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_programme_id uuid;
  v_parent funding_publisher_private.programme_revisions%rowtype;
  v_revision_id uuid := pg_catalog.gen_random_uuid();
  v_revision_number integer;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  select programme_id into v_programme_id
  from funding_publisher_private.programme_revisions
  where id = p_parent_revision_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'Parent revision not found';
  end if;

  perform 1
  from funding_publisher_private.programmes
  where id = v_programme_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Programme not found';
  end if;

  select * into v_parent
  from funding_publisher_private.programme_revisions
  where id = p_parent_revision_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Parent revision not found';
  end if;
  if v_parent.status <> 'changes_requested' then
    raise exception using errcode = 'P0001', message = 'Parent revision is not awaiting changes';
  end if;
  if v_parent.submitted_by <> p_editor_id then
    raise exception using errcode = '42501', message = 'Only the original submitting editor can create this follow-up revision';
  end if;
  if not exists (
    select 1
    from funding_publisher_private.review_decisions
    where revision_id = v_parent.id
      and decision = 'changes_requested'
  ) then
    raise exception using errcode = 'P0001', message = 'Parent revision has no changes-requested decision';
  end if;
  if exists (
    select 1
    from funding_publisher_private.programme_revisions
    where supersedes_revision_id = v_parent.id
  ) then
    raise exception using errcode = 'P0001', message = 'A follow-up revision already exists';
  end if;

  perform funding_publisher_private.assert_active_editor(p_editor_id);

  select coalesce(max(revision_number), 0) + 1
  into v_revision_number
  from funding_publisher_private.programme_revisions
  where programme_id = v_programme_id;

  insert into funding_publisher_private.programme_revisions (
    id, programme_id, revision_number, submitted_by, status, funder_name,
    funder_website, programme_name, summary, instrument_type, geographic_scope,
    opportunity_status, official_programme_url, last_verified_at, private_notes,
    source_evidence, supersedes_revision_id
  ) values (
    v_revision_id, v_parent.programme_id, v_revision_number, p_editor_id, 'draft',
    v_parent.funder_name, v_parent.funder_website, v_parent.programme_name,
    v_parent.summary, v_parent.instrument_type, v_parent.geographic_scope,
    v_parent.opportunity_status, v_parent.official_programme_url,
    v_parent.last_verified_at, v_parent.private_notes, v_parent.source_evidence,
    v_parent.id
  );

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (pg_catalog.gen_random_uuid(), v_revision_id, v_programme_id, p_editor_id, 'revision_created');

  return v_revision_id;
end;
$function$;

revoke all on function funding_publisher_private.create_followup_revision(uuid,uuid)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.create_followup_revision(uuid,uuid)
  to service_role;

create function funding_publisher_private.withdraw_programme(
  p_revision_id uuid,
  p_publisher_id uuid,
  p_withdrawal_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_programme_id uuid;
  v_revision funding_publisher_private.programme_revisions%rowtype;
  v_deleted integer;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  if p_withdrawal_reason is null or pg_catalog.length(pg_catalog.btrim(p_withdrawal_reason)) = 0 then
    raise exception using errcode = '22023', message = 'A non-empty private withdrawal reason is required';
  end if;
  if pg_catalog.length(p_withdrawal_reason) > 1000 then
    raise exception using errcode = '22023', message = 'Withdrawal reason must be no more than 1,000 characters';
  end if;

  select programme_id into v_programme_id
  from funding_publisher_private.programme_revisions
  where id = p_revision_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;

  -- Programme lock serializes withdrawal with publication and follow-up
  -- revision allocation. Both operations use programme-before-revision order.
  perform 1
  from funding_publisher_private.programmes
  where id = v_programme_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Programme not found';
  end if;

  select * into v_revision
  from funding_publisher_private.programme_revisions
  where id = p_revision_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;
  if v_revision.status <> 'published' then
    raise exception using errcode = 'P0001', message = 'Only a published programme can be withdrawn';
  end if;

  perform funding_publisher_private.assert_active_publisher(p_publisher_id);

  delete from public.funding_programmes_publisher_poc
  where programme_id = v_revision.programme_id
    and revision_id = v_revision.id;
  get diagnostics v_deleted = row_count;
  if v_deleted <> 1 then
    raise exception using errcode = 'P0001', message = 'Published public record is missing';
  end if;

  update funding_publisher_private.programme_revisions
  set status = 'withdrawn',
      withdrawn_by = p_publisher_id,
      withdrawn_at = pg_catalog.now(),
      withdrawal_reason = pg_catalog.btrim(p_withdrawal_reason)
  where id = v_revision.id;

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (pg_catalog.gen_random_uuid(), v_revision.id, v_revision.programme_id,
     p_publisher_id, 'withdrawn');

  return v_revision.id;
end;
$function$;

revoke all on function funding_publisher_private.withdraw_programme(uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.withdraw_programme(uuid,uuid,text)
  to service_role;

create function funding_publisher_private.create_draft(
  p_programme_id uuid,
  p_editor_id uuid,
  p_funder_name text,
  p_funder_website text,
  p_programme_name text,
  p_summary text,
  p_instrument_type text,
  p_geographic_scope text[],
  p_opportunity_status text,
  p_official_programme_url text,
  p_last_verified_at timestamptz,
  p_private_notes text,
  p_source_evidence jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_revision_id uuid := pg_catalog.gen_random_uuid();
  v_revision_number integer;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  perform funding_publisher_private.assert_active_editor(p_editor_id);

  perform 1
  from funding_publisher_private.programmes
  where id = p_programme_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Programme not found';
  end if;

  select coalesce(max(revision_number), 0) + 1
  into v_revision_number
  from funding_publisher_private.programme_revisions
  where programme_id = p_programme_id;

  insert into funding_publisher_private.programme_revisions (
    id, programme_id, revision_number, submitted_by, status, funder_name,
    funder_website, programme_name, summary, instrument_type, geographic_scope,
    opportunity_status, official_programme_url, last_verified_at, private_notes,
    source_evidence
  ) values (
    v_revision_id, p_programme_id, v_revision_number, p_editor_id, 'draft',
    p_funder_name, p_funder_website, p_programme_name, p_summary,
    p_instrument_type, p_geographic_scope, p_opportunity_status,
    p_official_programme_url, p_last_verified_at,
    coalesce(p_private_notes, ''), coalesce(p_source_evidence, '{}'::jsonb)
  );

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (pg_catalog.gen_random_uuid(), v_revision_id, p_programme_id, p_editor_id, 'draft_created');

  return v_revision_id;
end;
$function$;

revoke all on function funding_publisher_private.create_draft(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) from public, anon, authenticated;
grant execute on function funding_publisher_private.create_draft(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) to service_role;

create function funding_publisher_private.update_draft(
  p_revision_id uuid,
  p_editor_id uuid,
  p_funder_name text,
  p_funder_website text,
  p_programme_name text,
  p_summary text,
  p_instrument_type text,
  p_geographic_scope text[],
  p_opportunity_status text,
  p_official_programme_url text,
  p_last_verified_at timestamptz,
  p_private_notes text,
  p_source_evidence jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_revision funding_publisher_private.programme_revisions%rowtype;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  select * into v_revision
  from funding_publisher_private.programme_revisions
  where id = p_revision_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;
  if v_revision.status <> 'draft' then
    raise exception using errcode = 'P0001', message = 'Only draft revisions can be edited';
  end if;
  if v_revision.submitted_by <> p_editor_id then
    raise exception using errcode = '42501', message = 'Only the submitting editor can edit this draft';
  end if;
  perform funding_publisher_private.assert_active_editor(p_editor_id);

  update funding_publisher_private.programme_revisions
  set funder_name = p_funder_name,
      funder_website = p_funder_website,
      programme_name = p_programme_name,
      summary = p_summary,
      instrument_type = p_instrument_type,
      geographic_scope = p_geographic_scope,
      opportunity_status = p_opportunity_status,
      official_programme_url = p_official_programme_url,
      last_verified_at = p_last_verified_at,
      private_notes = coalesce(p_private_notes, ''),
      source_evidence = coalesce(p_source_evidence, '{}'::jsonb)
  where id = p_revision_id;

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (pg_catalog.gen_random_uuid(), p_revision_id, v_revision.programme_id, p_editor_id, 'draft_updated');

  return p_revision_id;
end;
$function$;

revoke all on function funding_publisher_private.update_draft(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) from public, anon, authenticated;
grant execute on function funding_publisher_private.update_draft(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) to service_role;

create function funding_publisher_private.submit_revision(
  p_revision_id uuid,
  p_editor_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_revision funding_publisher_private.programme_revisions%rowtype;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  select * into v_revision
  from funding_publisher_private.programme_revisions
  where id = p_revision_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;
  if v_revision.status <> 'draft' then
    raise exception using errcode = 'P0001', message = 'Only draft revisions can be submitted';
  end if;
  if v_revision.submitted_by <> p_editor_id then
    raise exception using errcode = '42501', message = 'Only the submitting editor can submit this draft';
  end if;
  perform funding_publisher_private.assert_active_editor(p_editor_id);

  update funding_publisher_private.programme_revisions
  set status = 'pending_review',
      submitted_at = pg_catalog.now()
  where id = p_revision_id;

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (pg_catalog.gen_random_uuid(), p_revision_id, v_revision.programme_id, p_editor_id, 'submitted');

  return p_revision_id;
end;
$function$;

revoke all on function funding_publisher_private.submit_revision(uuid,uuid)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.submit_revision(uuid,uuid)
  to service_role;


create or replace function funding_publisher_private.publish_revision(
  p_revision_id uuid,
  p_reviewer_id uuid,
  p_reviewer_notes text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_revision funding_publisher_private.programme_revisions%rowtype;
  v_programme_id uuid;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  select programme_id into v_programme_id
  from funding_publisher_private.programme_revisions
  where id = p_revision_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;

  -- Lock programme before revision so publication serializes with withdrawal.
  perform 1
  from funding_publisher_private.programmes
  where id = v_programme_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Programme not found';
  end if;

  select *
  into v_revision
  from funding_publisher_private.programme_revisions
  where id = p_revision_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'Revision not found';
  end if;

  if v_revision.status <> 'pending_review' then
    raise exception using errcode = 'P0001', message = 'Revision is not pending review';
  end if;

  if v_revision.submitted_by = p_reviewer_id then
    raise exception using errcode = '42501', message = 'Submitter cannot approve own revision';
  end if;

  -- Lock both administrator and feature-membership rows for the duration
  -- of this transaction. A concurrent revocation/update must wait; if it
  -- committed first, these checks observe the revoked state and deny.
  perform 1
  from public.admin_users
  where user_id = v_revision.submitted_by
    and active = true
    and role in ('owner', 'team_member')
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Submitting editor is not an active administrator';
  end if;

  perform 1
  from funding_membership_private_poc.memberships
  where user_id = v_revision.submitted_by
    and permission = 'editor'
    and active = true
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Submitting editor is not active';
  end if;

  perform 1
  from public.admin_users
  where user_id = p_reviewer_id
    and active = true
    and role in ('owner', 'team_member')
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Reviewer is not an active administrator';
  end if;

  perform 1
  from funding_membership_private_poc.memberships
  where user_id = p_reviewer_id
    and permission = 'publisher'
    and active = true
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Reviewer is not an active publisher';
  end if;

  insert into funding_publisher_private.review_decisions
    (id, revision_id, reviewer_id, decision, reviewer_notes)
  values
    (gen_random_uuid(), v_revision.id, p_reviewer_id, 'approved', coalesce(p_reviewer_notes, ''));

  -- Explicit allowlist: private_notes and source_evidence are intentionally omitted.
  insert into public.funding_programmes_publisher_poc (
    programme_id, revision_id, funder_name, funder_website, programme_name,
    summary, instrument_type, geographic_scope, opportunity_status,
    official_programme_url, last_verified_at, publication_status
  ) values (
    v_revision.programme_id, v_revision.id, v_revision.funder_name,
    v_revision.funder_website, v_revision.programme_name, v_revision.summary,
    v_revision.instrument_type, v_revision.geographic_scope,
    v_revision.opportunity_status, v_revision.official_programme_url,
    v_revision.last_verified_at, 'published'
  );

  update funding_publisher_private.programme_revisions
  set status = 'published', reviewed_by = p_reviewer_id, reviewed_at = now()
  where id = v_revision.id;

  insert into funding_publisher_private.publication_audit
    (id, revision_id, programme_id, actor_id, action)
  values
    (gen_random_uuid(), v_revision.id, v_revision.programme_id, p_reviewer_id, 'published');

  return v_revision.id;
end;
$function$;

revoke all on function funding_publisher_private.publish_revision(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function funding_publisher_private.publish_revision(uuid, uuid, text)
  to service_role;

-- Narrow Data API entry point for the trusted Edge Function.
-- The private transaction remains inaccessible to browser roles.
create or replace function public.funding_directory_publish_revision_poc(
  p_revision_id uuid,
  p_reviewer_id uuid,
  p_reviewer_notes text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  return funding_publisher_private.publish_revision(
    p_revision_id,
    p_reviewer_id,
    p_reviewer_notes
  );
end;
$function$;

revoke all on function public.funding_directory_publish_revision_poc(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.funding_directory_publish_revision_poc(uuid, uuid, text)
  to service_role;


-- Narrow server-only Data API wrappers for editor draft lifecycle operations.
create function public.funding_directory_create_draft_poc(
  p_programme_id uuid, p_editor_id uuid, p_funder_name text, p_funder_website text,
  p_programme_name text, p_summary text, p_instrument_type text,
  p_geographic_scope text[], p_opportunity_status text, p_official_programme_url text,
  p_last_verified_at timestamptz, p_private_notes text, p_source_evidence jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return funding_publisher_private.create_draft(
    p_programme_id, p_editor_id, p_funder_name, p_funder_website,
    p_programme_name, p_summary, p_instrument_type, p_geographic_scope,
    p_opportunity_status, p_official_programme_url, p_last_verified_at,
    p_private_notes, p_source_evidence
  );
end;
$function$;
revoke all on function public.funding_directory_create_draft_poc(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) from public, anon, authenticated;
grant execute on function public.funding_directory_create_draft_poc(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) to service_role;

create function public.funding_directory_update_draft_poc(
  p_revision_id uuid, p_editor_id uuid, p_funder_name text, p_funder_website text,
  p_programme_name text, p_summary text, p_instrument_type text,
  p_geographic_scope text[], p_opportunity_status text, p_official_programme_url text,
  p_last_verified_at timestamptz, p_private_notes text, p_source_evidence jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return funding_publisher_private.update_draft(
    p_revision_id, p_editor_id, p_funder_name, p_funder_website,
    p_programme_name, p_summary, p_instrument_type, p_geographic_scope,
    p_opportunity_status, p_official_programme_url, p_last_verified_at,
    p_private_notes, p_source_evidence
  );
end;
$function$;
revoke all on function public.funding_directory_update_draft_poc(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) from public, anon, authenticated;
grant execute on function public.funding_directory_update_draft_poc(
  uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb
) to service_role;

create function public.funding_directory_submit_revision_poc(
  p_revision_id uuid, p_editor_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return funding_publisher_private.submit_revision(p_revision_id, p_editor_id);
end;
$function$;
revoke all on function public.funding_directory_submit_revision_poc(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.funding_directory_submit_revision_poc(uuid,uuid)
  to service_role;



create function public.funding_directory_review_revision_poc(
  p_revision_id uuid, p_reviewer_id uuid, p_decision text, p_reviewer_notes text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return funding_publisher_private.review_revision(
    p_revision_id, p_reviewer_id, p_decision, p_reviewer_notes
  );
end;
$function$;
revoke all on function public.funding_directory_review_revision_poc(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.funding_directory_review_revision_poc(uuid,uuid,text,text)
  to service_role;


create function public.funding_directory_create_followup_revision_poc(
  p_parent_revision_id uuid, p_editor_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return funding_publisher_private.create_followup_revision(
    p_parent_revision_id, p_editor_id
  );
end;
$function$;
revoke all on function public.funding_directory_create_followup_revision_poc(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.funding_directory_create_followup_revision_poc(uuid,uuid)
  to service_role;

create function public.funding_directory_withdraw_programme_poc(
  p_revision_id uuid, p_publisher_id uuid, p_withdrawal_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return funding_publisher_private.withdraw_programme(
    p_revision_id, p_publisher_id, p_withdrawal_reason
  );
end;
$function$;
revoke all on function public.funding_directory_withdraw_programme_poc(uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function public.funding_directory_withdraw_programme_poc(uuid,uuid,text)
  to service_role;


-- LOCAL POC TEST HELPER ONLY. Never add this private-data snapshot RPC to production.
create function public.funding_directory_test_revision_snapshot_poc(p_programme_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  return coalesce((
    select pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'revision_id', id,
        'revision_number', revision_number,
        'status', status,
        'supersedes_revision_id', supersedes_revision_id
      )
      order by revision_number
    )
    from funding_publisher_private.programme_revisions
    where programme_id = p_programme_id
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.funding_directory_test_revision_snapshot_poc(uuid)
  from public, anon, authenticated;
grant execute on function public.funding_directory_test_revision_snapshot_poc(uuid)
  to service_role;


-- LOCAL POC TEST HELPER ONLY. Assign a gateway-created synthetic editor to a
-- seeded pending revision so the gateway test can verify Auth-derived ownership.
create function public.funding_directory_test_assign_revision_editor_poc(
  p_revision_id uuid,
  p_editor_id uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_updated integer;
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  update funding_publisher_private.programme_revisions
  set submitted_by = p_editor_id
  where id = p_revision_id
    and status = 'pending_review';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception using errcode = 'P0001', message = 'Expected one pending synthetic revision';
  end if;
end;
$function$;
revoke all on function public.funding_directory_test_assign_revision_editor_poc(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.funding_directory_test_assign_revision_editor_poc(uuid,uuid)
  to service_role;

insert into public.admin_users (user_id, full_name, role, active) values
  ('10000000-0000-4000-8000-000000000001', 'Synthetic Submitter', 'team_member', true),
  ('10000000-0000-4000-8000-000000000002', 'Synthetic Publisher', 'team_member', true),
  ('10000000-0000-4000-8000-000000000003', 'Synthetic Inactive Administrator', 'team_member', false),
  ('10000000-0000-4000-8000-000000000004', 'Synthetic Publisher Without Grant', 'team_member', true),
  ('10000000-0000-4000-8000-000000000005', 'Synthetic Editor Missing Grant', 'team_member', true),
  ('10000000-0000-4000-8000-000000000006', 'Synthetic Inactive Submitter', 'team_member', false);

insert into funding_publisher_private.programmes (id, internal_notes) values
  ('20000000-0000-4000-8000-000000000001', 'PRIVATE PROGRAMME MASTER NOTE'),
  ('20000000-0000-4000-8000-000000000002', 'PRIVATE REVOCATION-RACE PROGRAMME NOTE'),
  ('20000000-0000-4000-8000-000000000003', 'PRIVATE GATEWAY DRAFT PROGRAMME NOTE'),
  ('20000000-0000-4000-8000-000000000004', 'PRIVATE PG TAP DRAFT PROGRAMME NOTE'),
  ('20000000-0000-4000-8000-000000000005', 'PRIVATE REJECTION TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000006', 'PRIVATE CHANGE REQUEST TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000007', 'PRIVATE BLANK REASON TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000008', 'PRIVATE INACTIVE PUBLISHER TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000009', 'PRIVATE NO PUBLISHER GRANT TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000010', 'PRIVATE INACTIVE SUBMITTER TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000011', 'PRIVATE LONG REASON TEST PROGRAMME'),
  ('20000000-0000-4000-8000-000000000012', 'PRIVATE PUBLISH WITHDRAW RACE PROGRAMME'),
  ('20000000-0000-4000-8000-000000000013', 'PRIVATE DEDICATED WITHDRAWAL TEST PROGRAMME');

insert into funding_publisher_private.programme_revisions (
  id, programme_id, revision_number, submitted_by, status, funder_name,
  funder_website, programme_name, summary, instrument_type, geographic_scope,
  opportunity_status, official_programme_url, last_verified_at, private_notes,
  source_evidence
) values
(
  '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001',
  1,
  '10000000-0000-4000-8000-000000000001',
  'pending_review',
  'Synthetic Funder',
  'https://example.invalid',
  'Synthetic Growth Grant',
  'A synthetic public summary.',
  'grant',
  array['national'],
  'unconfirmed',
  'https://example.invalid/programme',
  now(),
  'PRIVATE REVISION NOTE - MUST NEVER BE PUBLIC',
  '{"private_snapshot":"DO NOT PUBLISH","source_url":"https://example.invalid/source"}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000001',
  2,
  '10000000-0000-4000-8000-000000000001',
  'draft',
  'Synthetic Funder',
  'https://example.invalid',
  'Synthetic Draft Revision',
  'This draft is not public.',
  'grant',
  array['national'],
  'unconfirmed',
  'https://example.invalid/draft',
  now(),
  'PRIVATE DRAFT NOTE',
  '{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000003',
  '20000000-0000-4000-8000-000000000001',
  3,
  '10000000-0000-4000-8000-000000000005',
  'pending_review',
  'Synthetic Funder',
  'https://example.invalid',
  'Synthetic Revision Missing Editor Grant',
  'Synthetic test only.',
  'grant',
  array['national'],
  'unconfirmed',
  'https://example.invalid/missing-editor',
  now(),
  'PRIVATE NOTE',
  '{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000004',
  '20000000-0000-4000-8000-000000000001',
  4,
  '10000000-0000-4000-8000-000000000006',
  'pending_review',
  'Synthetic Funder',
  'https://example.invalid',
  'Synthetic Revision Inactive Submitter',
  'Synthetic test only.',
  'grant',
  array['national'],
  'unconfirmed',
  'https://example.invalid/inactive-submitter',
  now(),
  'PRIVATE NOTE',
  '{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000006',
  '20000000-0000-4000-8000-000000000005',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision to Reject',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/reject',now(),'PRIVATE REJECTION NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000007',
  '20000000-0000-4000-8000-000000000006',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision Changes Requested',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/changes',now(),'PRIVATE CHANGE REQUEST NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000008',
  '20000000-0000-4000-8000-000000000007',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision Blank Reason',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/blank-reason',now(),'PRIVATE BLANK REASON NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000009',
  '20000000-0000-4000-8000-000000000008',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision Inactive Publisher',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/inactive-publisher',now(),'PRIVATE INACTIVE PUBLISHER NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000010',
  '20000000-0000-4000-8000-000000000009',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision Missing Publisher Grant',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/no-publisher-grant',now(),'PRIVATE NO GRANT NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000011',
  '20000000-0000-4000-8000-000000000010',
  1,'10000000-0000-4000-8000-000000000006','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision Inactive Submitter',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/inactive-submitter-review',now(),'PRIVATE INACTIVE SUBMITTER NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000012',
  '20000000-0000-4000-8000-000000000011',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Revision Long Reason',
  'Private test only.','grant',array['national'],'unconfirmed',
  'https://example.invalid/long-reason',now(),'PRIVATE LONG REASON NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000013',
  '20000000-0000-4000-8000-000000000006',
  2,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Second Follow-up Parent',
  'Second synthetic changes-requested parent for revision sequence race.',
  'grant',array['national'],'unconfirmed',
  'https://example.invalid/second-follow-up-parent',now(),
  'PRIVATE SECOND FOLLOW-UP PARENT NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000014',
  '20000000-0000-4000-8000-000000000012',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Publish Withdrawal Race',
  'Synthetic pending revision used to test concurrent publication and withdrawal.',
  'grant',array['national'],'unconfirmed',
  'https://example.invalid/publish-withdraw-race',now(),
  'PRIVATE PUBLISH WITHDRAW RACE NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000015',
  '20000000-0000-4000-8000-000000000013',
  1,'10000000-0000-4000-8000-000000000001','pending_review',
  'Synthetic Funder','https://example.invalid','Synthetic Dedicated Withdrawal Test',
  'Synthetic programme used for the standalone gateway withdrawal test.',
  'grant',array['national'],'unconfirmed',
  'https://example.invalid/dedicated-withdrawal',now(),
  'PRIVATE DEDICATED WITHDRAWAL NOTE','{}'::jsonb
),
(
  '30000000-0000-4000-8000-000000000005',
  '20000000-0000-4000-8000-000000000002',
  1,
  '10000000-0000-4000-8000-000000000001',
  'pending_review',
  'Synthetic Funder',
  'https://example.invalid',
  'Synthetic Revision for Revocation Race',
  'Synthetic concurrency test only.',
  'grant',
  array['national'],
  'unconfirmed',
  'https://example.invalid/revocation-race',
  now(),
  'PRIVATE REVOCATION RACE NOTE',
  '{}'::jsonb
);

commit;
