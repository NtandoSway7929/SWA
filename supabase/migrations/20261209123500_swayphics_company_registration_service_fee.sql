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

-- Keep admin package descriptions aligned: the bundles include Swayphics' registration assistance,
-- not CIPC/statutory fees or third-party pass-through charges. Package prices remain unchanged.
update public.services
   set description = case lower(name)
       when 'starter package' then 'Once-off bundle: Logo Design, Business Card Design, Business Letterhead Design and Company Registration assistance. Company Registration covers Swayphics’ administrative assistance only; applicable CIPC, statutory and other third-party charges are additional and confirmed before submission.'
       when 'launch package' then 'Once-off bundle: Starter Package plus a responsive one-page Launch Page website of up to six content sections, Google Business Profile setup and Professional Email Setup. Company Registration covers Swayphics’ administrative assistance only; applicable CIPC, statutory and other third-party charges are additional and confirmed before submission.'
       when 'growth package' then 'Once-off bundle: Launch Package plus WhatsApp Business Setup, AI Customer Reply Setup, Review Collection System, Digital Business Card / Link-in-Bio and one month of Basic Website Care. Company Registration covers Swayphics’ administrative assistance only; applicable CIPC, statutory and other third-party charges are additional and confirmed before submission. Ongoing care after the included month is not included.'
       else description
   end,
       updated_at = now()
 where lower(name) = any (array['starter package','launch package','growth package']::text[]);

commit;
