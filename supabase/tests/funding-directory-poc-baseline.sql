-- Funding directory read-model proof of concept.
-- DISPOSABLE LOCAL SUPABASE ONLY. Never apply to hosted projects.
-- Uses synthetic records and deliberately creates no applicant/supplier data.

begin;

create schema funding_private;

create table funding_private.programmes (
  id uuid primary key,
  slug text not null unique,
  programme_name text not null,
  internal_notes text,
  publication_status text not null check (
    publication_status in ('draft', 'pending_review', 'published', 'rejected')
  ),
  created_at timestamptz not null default now()
);

create table public.funding_programmes_public (
  id uuid primary key,
  slug text not null unique,
  funder_name text not null,
  programme_name text not null,
  summary text not null,
  instrument_type text not null,
  geographic_scope text[] not null default '{}',
  opportunity_status text not null check (
    opportunity_status in ('open', 'rolling', 'upcoming', 'closed', 'unconfirmed')
  ),
  official_programme_url text not null check (official_programme_url like 'https://%'),
  last_verified_at timestamptz not null,
  publication_status text not null check (publication_status in ('published', 'withdrawn'))
);

alter table funding_private.programmes enable row level security;
alter table public.funding_programmes_public enable row level security;

-- Private source-of-truth records are not available to client roles.
revoke all on schema funding_private from public, anon, authenticated;
revoke all on all tables in schema funding_private from public, anon, authenticated;
grant usage on schema funding_private to service_role;
grant all on all tables in schema funding_private to service_role;

-- Public read model grants SELECT only; RLS filters withdrawn/unpublished rows.
revoke all on public.funding_programmes_public from public, anon, authenticated;
grant select on public.funding_programmes_public to anon, authenticated;
grant all on public.funding_programmes_public to service_role;

create policy funding_public_read_published
on public.funding_programmes_public
for select
to anon, authenticated
using (publication_status = 'published');

insert into funding_private.programmes
  (id, slug, programme_name, internal_notes, publication_status)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'synthetic-published', 'Synthetic Published Programme',
   'PRIVATE TEST NOTE - MUST NEVER BE PUBLIC', 'published'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'synthetic-draft', 'Synthetic Draft Programme',
   'DRAFT INTERNAL NOTE', 'draft');

insert into public.funding_programmes_public
  (id, slug, funder_name, programme_name, summary, instrument_type,
   geographic_scope, opportunity_status, official_programme_url,
   last_verified_at, publication_status)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'synthetic-published', 'Synthetic Funder',
   'Synthetic Published Programme', 'Synthetic public summary only.', 'grant',
   array['national'], 'unconfirmed', 'https://example.invalid/funder/programme',
   now(), 'published'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'synthetic-draft', 'Synthetic Funder',
   'Synthetic Draft Programme', 'This draft must not be visible.', 'loan',
   array['national'], 'unconfirmed', 'https://example.invalid/funder/draft',
   now(), 'withdrawn');

commit;
