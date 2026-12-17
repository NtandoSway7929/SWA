-- STAGING-ONLY fixture for Phase 4 Staging.
-- This database is a BOF-focused environment and does not contain the core
-- Swayphics testimonials table. Recreate the production pre-remediation
-- testimonial schema/policies here so the security migration can be tested.
-- DO NOT apply this fixture to production.

begin;

create table public.testimonials (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  business text,
  role text,
  quote text not null,
  rating integer not null default 5,
  image_url text,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  publication_consent boolean not null default false,
  publication_consent_at timestamptz,
  publication_consent_source text,
  publication_consent_version text,
  constraint testimonials_rating_check check (rating >= 1 and rating <= 5),
  constraint testimonials_publication_consent_source_check
    check (
      publication_consent_source is null
      or publication_consent_source in ('website_form', 'owner_confirmation')
    )
);

alter table public.testimonials enable row level security;

-- Match the production active-admin helper's hardened search_path behaviour.
create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
      and active = true
  );
$function$;

create or replace function public.set_testimonial_publication_consent_timestamp()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.publication_consent is true then
    if new.publication_consent_at is null then
      new.publication_consent_at := now();
    end if;
  else
    new.publication_consent_at := null;
    new.publication_consent_source := null;
    new.publication_consent_version := null;
  end if;
  return new;
end;
$function$;

create trigger trg_testimonial_publication_consent_timestamp
before insert or update of publication_consent, publication_consent_at
on public.testimonials
for each row
execute function public.set_testimonial_publication_consent_timestamp();

-- Recreate the exact legacy owner policy that the remediation must remove.
create policy "Admin can manage testimonials"
on public.testimonials
for all
to authenticated
using (auth.uid() = 'c3fc6ca5-8785-4948-88a7-a208652cf9a0'::uuid)
with check (auth.uid() = 'c3fc6ca5-8785-4948-88a7-a208652cf9a0'::uuid);

create policy "Public can submit testimonials"
on public.testimonials
for insert
to anon, authenticated
with check (
  approved is false
  and publication_consent is true
  and publication_consent_source = 'website_form'
  and publication_consent_version = '2026-12-14-v1'
);

create policy "Public can view approved testimonials"
on public.testimonials
for select
to anon, authenticated
using (approved is true and publication_consent is true);

create policy "Swayphics admins can manage testimonials"
on public.testimonials
for all
to authenticated
using (public.is_swayphics_admin())
with check (public.is_swayphics_admin());

grant select, insert on public.testimonials to anon;
grant select, update on public.testimonials to authenticated;

commit;
