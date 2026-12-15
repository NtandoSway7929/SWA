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
  status text not null check (status in ('draft','pending_review','published','rejected')),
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
  unique (programme_id, revision_number)
);

create table funding_publisher_private.review_decisions (
  id uuid primary key,
  revision_id uuid not null references funding_publisher_private.programme_revisions(id),
  reviewer_id uuid not null,
  decision text not null check (decision in ('approved','rejected')),
  reviewer_notes text not null,
  decided_at timestamptz not null default now(),
  unique (revision_id)
);

create table funding_publisher_private.publication_audit (
  id uuid primary key,
  revision_id uuid not null references funding_publisher_private.programme_revisions(id),
  programme_id uuid not null,
  actor_id uuid not null,
  action text not null check (action in ('published')),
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

revoke all on public.funding_programmes_publisher_poc from public, anon, authenticated;
grant select on public.funding_programmes_publisher_poc to anon, authenticated;
grant all on public.funding_programmes_publisher_poc to service_role;

create policy funding_publisher_poc_public_read
on public.funding_programmes_publisher_poc
for select to anon, authenticated
using (publication_status = 'published');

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
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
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
    raise exception using errcode = 'P0001', message = 'Submitter cannot approve own revision';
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
    raise exception using errcode = 'P0001', message = 'Submitting editor is not an active administrator';
  end if;

  perform 1
  from funding_membership_private_poc.memberships
  where user_id = v_revision.submitted_by
    and permission = 'editor'
    and active = true
  for share;
  if not found then
    raise exception using errcode = 'P0001', message = 'Submitting editor is not active';
  end if;

  perform 1
  from public.admin_users
  where user_id = p_reviewer_id
    and active = true
    and role in ('owner', 'team_member')
  for share;
  if not found then
    raise exception using errcode = 'P0001', message = 'Reviewer is not an active administrator';
  end if;

  perform 1
  from funding_membership_private_poc.memberships
  where user_id = p_reviewer_id
    and permission = 'publisher'
    and active = true
  for share;
  if not found then
    raise exception using errcode = 'P0001', message = 'Reviewer is not an active publisher';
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

-- Narrow exposed-schema wrapper for the trusted Edge Function. The private
-- publication routine remains in the non-exposed schema.
create function public.funding_directory_publish_revision_poc(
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
    p_revision_id, p_reviewer_id, p_reviewer_notes
  );
end;
$function$;
revoke all on function public.funding_directory_publish_revision_poc(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.funding_directory_publish_revision_poc(uuid, uuid, text)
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

insert into public.admin_users (user_id, full_name, role, active) values
  ('10000000-0000-4000-8000-000000000001', 'Synthetic Submitter', 'team_member', true),
  ('10000000-0000-4000-8000-000000000002', 'Synthetic Publisher', 'team_member', true),
  ('10000000-0000-4000-8000-000000000003', 'Synthetic Inactive Administrator', 'team_member', false),
  ('10000000-0000-4000-8000-000000000004', 'Synthetic Publisher Without Grant', 'team_member', true),
  ('10000000-0000-4000-8000-000000000005', 'Synthetic Editor Missing Grant', 'team_member', true),
  ('10000000-0000-4000-8000-000000000006', 'Synthetic Inactive Submitter', 'team_member', false);

insert into funding_publisher_private.programmes (id, internal_notes)
values ('20000000-0000-4000-8000-000000000001', 'PRIVATE PROGRAMME MASTER NOTE');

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
);

commit;
