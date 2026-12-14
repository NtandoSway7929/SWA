-- Records explicit permission for testimonial publication.
-- Existing Primrose Delights consent was confirmed by the Swayphics owner
-- on 2026-12-14; this timestamp records when that confirmation was recorded,
-- not the original date on which permission was granted.

begin;

alter table public.testimonials
  add column if not exists publication_consent boolean not null default false,
  add column if not exists publication_consent_at timestamptz,
  add column if not exists publication_consent_source text,
  add column if not exists publication_consent_version text;

alter table public.testimonials
  drop constraint if exists testimonials_publication_consent_source_check;

alter table public.testimonials
  add constraint testimonials_publication_consent_source_check
  check (
    publication_consent_source is null
    or publication_consent_source in ('website_form', 'owner_confirmation')
  );

create or replace function public.set_testimonial_publication_consent_timestamp()
returns trigger
language plpgsql
set search_path = public
as $$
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
$$;

drop trigger if exists trg_testimonial_publication_consent_timestamp on public.testimonials;
create trigger trg_testimonial_publication_consent_timestamp
before insert or update of publication_consent, publication_consent_at
on public.testimonials
for each row
execute function public.set_testimonial_publication_consent_timestamp();

drop policy if exists "Public can submit testimonials" on public.testimonials;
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

drop policy if exists "Public can view approved testimonials" on public.testimonials;
create policy "Public can view approved testimonials"
on public.testimonials
for select
to anon, authenticated
using (approved is true and publication_consent is true);

update public.testimonials
set
  publication_consent = true,
  publication_consent_source = 'owner_confirmation',
  publication_consent_version = 'owner-confirmed-2026-12-14',
  publication_consent_at = now()
where id = '5cf0d7ce-c1ea-4478-8383-9abe4c729828'
  and approved is true;

commit;
