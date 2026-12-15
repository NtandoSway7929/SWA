-- Controlled publisher workflow POC.
-- DISPOSABLE LOCAL SUPABASE ONLY. Never apply to a hosted project.
-- Synthetic identities and programme facts only. No production objects are altered.

begin;

create schema funding_publisher_private;

-- A POC-only REST-readable permission mirror for the isolated Edge Function.
-- The exposed public schema is used here only because PostgREST does not expose
-- the private schema by default. Browser roles receive no table privileges.
create table public.admin_users (
  user_id uuid primary key,
  active boolean not null default true
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from public, anon, authenticated;
grant select on public.admin_users to service_role;

create table public.funding_directory_poc_memberships (
  user_id uuid not null,
  permission text not null check (permission in ('editor','publisher')),
  active boolean not null default true,
  primary key (user_id, permission)
);
alter table public.funding_directory_poc_memberships enable row level security;
revoke all on public.funding_directory_poc_memberships from public, anon, authenticated;
grant select on public.funding_directory_poc_memberships to service_role;

create table funding_publisher_private.directory_memberships (
  user_id uuid not null,
  permission text not null check (permission in ('editor','publisher')),
  active boolean not null default true,
  primary key (user_id, permission)
);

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

alter table funding_publisher_private.directory_memberships enable row level security;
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

  if not exists (
    select 1 from funding_publisher_private.directory_memberships
    where user_id = v_revision.submitted_by
      and permission = 'editor'
      and active = true
  ) then
    raise exception using errcode = 'P0001', message = 'Submitting editor is not active';
  end if;

  if not exists (
    select 1 from funding_publisher_private.directory_memberships
    where user_id = p_reviewer_id
      and permission = 'publisher'
      and active = true
  ) then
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

insert into public.funding_directory_poc_memberships (user_id, permission, active) values
  ('10000000-0000-4000-8000-000000000001', 'editor', true),
  ('10000000-0000-4000-8000-000000000001', 'publisher', true),
  ('10000000-0000-4000-8000-000000000002', 'publisher', true),
  ('10000000-0000-4000-8000-000000000003', 'publisher', false);

insert into funding_publisher_private.directory_memberships (user_id, permission, active) values
  ('10000000-0000-4000-8000-000000000001', 'editor', true),
  ('10000000-0000-4000-8000-000000000001', 'publisher', true),
  ('10000000-0000-4000-8000-000000000002', 'publisher', true),
  ('10000000-0000-4000-8000-000000000003', 'publisher', false);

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
);

commit;
