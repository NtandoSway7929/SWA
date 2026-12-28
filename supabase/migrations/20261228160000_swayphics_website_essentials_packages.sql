-- Introduce the affordable one-page Essentials offer and its three-page upgrade.
-- The former Launch Page catalogue row is retired from future selection only.
-- Existing quote/invoice line snapshots and agreed amounts are deliberately untouched.

begin;

update public.services
   set active = false,
       updated_at = now()
 where lower(name) = lower('Website Design — Launch Page')
   and active is distinct from false;

create temporary table _swayphics_website_essentials_catalogue (
    name text primary key,
    description text not null,
    category text not null,
    pricing_type text not null,
    default_price numeric(12,2),
    minimum_price numeric(12,2),
    maximum_price numeric(12,2),
    price_label text not null,
    recurring_interval text not null
) on commit drop;

insert into _swayphics_website_essentials_catalogue (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval
) values
(
    'Website Design — Essentials',
    'One-page responsive website with up to five content sections, direct contact links and basic on-page SEO. The client supplies approved text, logo and images.',
    'Digital Presence',
    'fixed',
    1950,
    1950,
    1950,
    'R1,950',
    'none'
),
(
    'Website Design — Essentials Plus',
    'Complete Essentials Plus package: R2,950 total for up to three responsive pages, typically Home, Services and Contact. Select this instead of, not in addition to, Website Design — Essentials. Includes simple navigation, direct contact routes and basic on-page SEO per page.',
    'Digital Presence',
    'fixed',
    2950,
    2950,
    2950,
    'R2,950',
    'none'
);

update public.services as service
   set description = catalogue.description,
       category = catalogue.category,
       pricing_type = catalogue.pricing_type,
       default_price = catalogue.default_price,
       minimum_price = catalogue.minimum_price,
       maximum_price = catalogue.maximum_price,
       price_label = catalogue.price_label,
       recurring_interval = catalogue.recurring_interval,
       active = true,
       updated_at = now()
  from _swayphics_website_essentials_catalogue as catalogue
 where lower(service.name) = lower(catalogue.name);

insert into public.services (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval, active
)
select
    catalogue.name,
    catalogue.description,
    catalogue.category,
    catalogue.pricing_type,
    catalogue.default_price,
    catalogue.minimum_price,
    catalogue.maximum_price,
    catalogue.price_label,
    catalogue.recurring_interval,
    true
from _swayphics_website_essentials_catalogue as catalogue
where not exists (
    select 1
      from public.services as existing
     where lower(existing.name) = lower(catalogue.name)
);

commit;
