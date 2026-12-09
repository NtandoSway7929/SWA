-- Add the approved Swayphics business launch bundles to the selectable admin service catalogue.
-- This data migration is idempotent and does not alter issued quotes, invoices or financial snapshots.

begin;

create temporary table _swayphics_business_launch_packages (
    name text primary key,
    description text not null,
    category text not null,
    pricing_type text not null check (pricing_type in ('fixed','range','from','custom')),
    default_price numeric(12,2),
    minimum_price numeric(12,2),
    maximum_price numeric(12,2),
    price_label text,
    recurring_interval text not null check (recurring_interval in ('none','monthly','yearly'))
) on commit drop;

insert into _swayphics_business_launch_packages (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval
) values
    (
        'Starter Package',
        'Once-off bundle: Logo Design, Business Card Design, Business Letterhead Design and Company Registration.',
        'Business Launch Packages','fixed',3499,3499,3499,'R3,499','none'
    ),
    (
        'Launch Package',
        'Once-off bundle: Starter Package plus a responsive one-page Launch Page website of up to six content sections, Google Business Profile setup and Professional Email Setup.',
        'Business Launch Packages','fixed',9499,9499,9499,'R9,499','none'
    ),
    (
        'Growth Package',
        'Once-off bundle: Launch Package plus WhatsApp Business Setup, AI Customer Reply Setup, Review Collection System, Digital Business Card / Link-in-Bio and one month of Basic Website Care. Ongoing care after the included month is not included.',
        'Business Launch Packages','fixed',15499,15499,15499,'R15,499','none'
    );

-- Update an existing canonical package in place if present. Historical quote and invoice
-- line-item snapshots remain unchanged; future documents use the package defaults.
update public.services as service
   set description = package.description,
       category = package.category,
       pricing_type = package.pricing_type,
       default_price = package.default_price,
       minimum_price = package.minimum_price,
       maximum_price = package.maximum_price,
       price_label = package.price_label,
       recurring_interval = package.recurring_interval,
       active = true,
       updated_at = now()
  from _swayphics_business_launch_packages as package
 where lower(service.name) = lower(package.name);

-- Insert only missing package records. The existing lower(name) unique index is the
-- duplicate guard if a package already exists with different capitalisation.
insert into public.services (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval, active
)
select
    package.name,
    package.description,
    package.category,
    package.pricing_type,
    package.default_price,
    package.minimum_price,
    package.maximum_price,
    package.price_label,
    package.recurring_interval,
    true
from _swayphics_business_launch_packages as package
where not exists (
    select 1
      from public.services as existing
     where lower(existing.name) = lower(package.name)
);

commit;
