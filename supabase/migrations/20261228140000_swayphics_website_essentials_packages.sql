-- Introduce the fixed-scope Essentials and Essentials Plus website offers.
-- Existing service records are promoted where possible to preserve service references.
-- Quote and invoice line-item snapshots are deliberately not modified.

begin;

update public.services as legacy
   set name = 'Website Design — Essentials'
 where lower(legacy.name) = lower('Website Design — Launch Page')
   and not exists (
       select 1 from public.services as current
        where lower(current.name) = lower('Website Design — Essentials')
   );

update public.services as legacy
   set name = 'Website Design — Essentials Plus'
 where lower(legacy.name) = lower('Website Design — Essential Business')
   and not exists (
       select 1 from public.services as current
        where lower(current.name) = lower('Website Design — Essentials Plus')
   );

update public.services
   set description = 'Fixed-scope one-page responsive website with up to five content sections, business and service overview, WhatsApp/phone/email/social links, location information, basic on-page SEO and one revision round. Client supplies approved text, logo and images; domain, hosting and paid third-party services are additional. Online stores, payments, booking systems, forms, blogs, portals and custom integrations are excluded.',
       category = 'Digital Presence',
       pricing_type = 'fixed',
       default_price = 1950,
       minimum_price = 1950,
       maximum_price = 1950,
       price_label = 'R1,950',
       recurring_interval = 'none',
       active = true,
       updated_at = now()
 where lower(name) = lower('Website Design — Essentials');

update public.services
   set description = 'Fixed-scope responsive website with up to three pages, typically Home, Services and Contact, simple navigation, WhatsApp/phone/email/social links, location information, basic on-page SEO and one revision round. Client supplies approved text, logo and images; domain, hosting and paid third-party services are additional. Online stores, payments, booking systems, forms, blogs, portals and custom integrations are excluded.',
       category = 'Digital Presence',
       pricing_type = 'fixed',
       default_price = 2950,
       minimum_price = 2950,
       maximum_price = 2950,
       price_label = 'R2,950',
       recurring_interval = 'none',
       active = true,
       updated_at = now()
 where lower(name) = lower('Website Design — Essentials Plus');

insert into public.services (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval, active
)
select
    'Website Design — Essentials',
    'Fixed-scope one-page responsive website with up to five content sections, business and service overview, WhatsApp/phone/email/social links, location information, basic on-page SEO and one revision round. Client supplies approved text, logo and images; domain, hosting and paid third-party services are additional. Online stores, payments, booking systems, forms, blogs, portals and custom integrations are excluded.',
    'Digital Presence', 'fixed', 1950, 1950, 1950, 'R1,950', 'none', true
where not exists (
    select 1 from public.services
     where lower(name) = lower('Website Design — Essentials')
);

insert into public.services (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval, active
)
select
    'Website Design — Essentials Plus',
    'Fixed-scope responsive website with up to three pages, typically Home, Services and Contact, simple navigation, WhatsApp/phone/email/social links, location information, basic on-page SEO and one revision round. Client supplies approved text, logo and images; domain, hosting and paid third-party services are additional. Online stores, payments, booking systems, forms, blogs, portals and custom integrations are excluded.',
    'Digital Presence', 'fixed', 2950, 2950, 2950, 'R2,950', 'none', true
where not exists (
    select 1 from public.services
     where lower(name) = lower('Website Design — Essentials Plus')
);

update public.services
   set active = false,
       updated_at = now()
 where lower(name) in (
    lower('Website Design — Launch Page'),
    lower('Website Design — Essential Business')
 );

update public.services
   set description = replace(
           description,
           'responsive one-page Launch Page website of up to six content sections',
           'responsive one-page Essentials website of up to five content sections'
       ),
       updated_at = now()
 where lower(name) = lower('Launch Package')
   and description like '%responsive one-page Launch Page website%';

commit;
