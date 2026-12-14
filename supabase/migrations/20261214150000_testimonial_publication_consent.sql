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

update public.portfolio_projects
set description = case title
  when 'Graffort Logo' then 'A logo design created for Graffort, presented as a distinct visual mark for the business.'
  when 'Swayphics Pricelist' then 'A branded Swayphics service pricelist that organises and presents the studio’s service offering in one place.'
  when 'Pageant Flyer' then 'A promotional flyer for a local pageant, using an elegant visual direction to present the event.'
  when 'CBBS & Graffort Collaboration Services Banner' then 'A vertical display banner presenting services offered through the collaboration between CBBS and Graffort.'
  when 'Ndondo Hair Boutique Brand Mockup' then 'A brand presentation showing Ndondo Hair Boutique’s visual identity applied across selected assets and product mockups.'
  when 'Primrose Delights Logo' then 'A logo designed for Primrose Delights, a business specialising in bakery products and sweet treats.'
  when 'Maisha’s Touch' then 'A demonstration website for a spa business, presenting its services alongside an online booking system.'
  when 'Ndondo Hair Boutique' then 'A brand identity pack for Ndondo Hair Boutique, including the primary logo, alternative logo versions, typography and selected brand mockups.'
  else description
end
where published is true
  and title in (
    'Graffort Logo',
    'Swayphics Pricelist',
    'Pageant Flyer',
    'CBBS & Graffort Collaboration Services Banner',
    'Ndondo Hair Boutique Brand Mockup',
    'Primrose Delights Logo',
    'Maisha’s Touch',
    'Ndondo Hair Boutique'
  );

commit;
