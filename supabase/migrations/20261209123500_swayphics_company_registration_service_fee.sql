-- Reprice Company Registration as a Swayphics service fee.
-- Applicable CIPC, statutory and other third-party charges are separate pass-through costs.
-- The midpoint (R800) is the default draft value for quotes/invoices; staff can edit it
-- within the published R650–R950 service-fee range after confirming the agreed scope.

begin;

update public.services
   set description = 'Administrative assistance through the applicable CIPC process. The service fee excludes CIPC, statutory and other third-party charges, confirmed before submission.',
       category = 'Business Systems',
       pricing_type = 'range',
       default_price = 800,
       minimum_price = 650,
       maximum_price = 950,
       price_label = 'R650–R950',
       recurring_interval = 'none',
       active = true,
       updated_at = now()
 where lower(name) = 'company registration';

insert into public.services (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval, active
)
select
    'Company Registration',
    'Administrative assistance through the applicable CIPC process. The service fee excludes CIPC, statutory and other third-party charges, confirmed before submission.',
    'Business Systems',
    'range',
    800,
    650,
    950,
    'R650–R950',
    'none',
    true
where not exists (
    select 1 from public.services where lower(name) = 'company registration'
);

commit;
