-- Verify approved admin service defaults and protection of historical financial snapshots.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(44);

select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Logo Design' and active),
    '2150.00|1800.00|2500.00|R1,800–R2,500',
    'logo design uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Brand Identity Starter' and active),
    '5500.00|4500.00|6500.00|R4,500–R6,500',
    'Brand Identity Starter uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Complete Brand Identity System' and active),
    '11500.00|8000.00|15000.00|R8,000–R15,000',
    'Complete Brand Identity System uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Business Card Design' and active),
    '550.00|450.00|650.00|R450–R650',
    'business card design uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Business Letterhead Design' and active),
    '450.00|350.00|550.00|R350–R550',
    'letterhead design uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Flyer Design' and active),
    '675.00|500.00|850.00|R500–R850',
    'flyer design uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Poster Design' and active),
    '825.00|650.00|1000.00|R650–R1,000',
    'poster design uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || minimum_price::text || '|' || coalesce(maximum_price::text,'null') || '|' || price_label
       from public.services where name='Packaging Design' and active),
    'from|1500.00|1500.00|null|From R1,500',
    'packaging design retains its approved starting price'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Apparel Design' and active),
    '675.00|450.00|900.00|R450–R900',
    'apparel design uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Google Business Profile' and active),
    '1200.00|900.00|1500.00|R900–R1,500',
    'Google Business Profile uses the approved price range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Professional Email Setup' and active),
    '650.00|450.00|850.00|R450–R850',
    'professional email setup matches the public price range'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Digital Business Card / Link-in-Bio' and active),
    '650.00|450.00|850.00|R450–R850',
    'digital business card pricing matches the public price range'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Appointment / Booking System' and active),
    '2250.00|1500.00|3000.00|R1,500–R3,000',
    'booking system pricing matches the public price range'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='AI Customer Reply Setup' and active),
    '3500.00|2500.00|4500.00|R2,500–R4,500',
    'AI customer reply setup pricing matches the public price range'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Review Collection System' and active),
    '1175.00|850.00|1500.00|R850–R1,500',
    'review collection pricing matches the public price range'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || recurring_interval
       from public.services where name='Basic Website Care' and active),
    '825.00|650.00|1000.00|R650–R1,000/month|monthly',
    'Basic Website Care uses the approved monthly range and midpoint draft default'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || recurring_interval
       from public.services where name='Managed Website & Digital Support' and active),
    '1875.00|1250.00|2500.00|R1,250–R2,500/month|monthly',
    'Managed Website & Digital Support uses the approved monthly range and midpoint draft default'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Company Registration' and active),
    'range|800.00|650.00|950.00|R650–R950',
    'Company Registration uses the approved service-fee range and R800 midpoint default'
);
select extensions.is(
    (select active::text || '|' || pricing_type || '|' || default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Website Design — Launch Page'),
    'true|fixed|4500.00|4500.00|4500.00|R4,500',
    'the original Launch Page package remains active at its original R4,500 fixed price'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Website Design — Essentials' and active),
    '1950.00|1950.00|1950.00|R1,950',
    'Essentials is one page at the approved fixed price'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label
       from public.services where name='Website Design — Essentials Plus' and active),
    '2950.00|2950.00|2950.00|R2,950',
    'Essentials Plus is up to three pages at the total package price'
);
select extensions.ok(
    (select description like '%R2,950 total%'
         and description like '%Select this instead of, not in addition to, Website Design — Essentials%'
       from public.services where name='Website Design — Essentials Plus' and active),
    'Essentials Plus is described as an alternative total package, not an additional charge'
);
select extensions.ok(
    (select description like '%client supplies the final approved copy, logo and images%'
         and description like '%conversion strategy, copywriting, enquiry forms and advanced integrations are excluded%'
       from public.services where name='Website Design — Essentials Plus' and active),
    'Essentials Plus is clearly scoped as a straightforward multi-page website using client-supplied content'
);
select extensions.ok(
    (select description like '%bespoke conversion-focused landing page%'
         and description like '%focused conversion planning%'
         and description like '%up to 600 words%'
         and description like '%two consolidated revision rounds%'
       from public.services where name='Website Design — Launch Page' and active),
    'Launch Page includes distinct conversion planning, scoped copywriting and two revision rounds'
);
select extensions.is(
    (select default_price::text || '|' || price_label
       from public.services where name='Website Design — Essential Business' and active),
    '8500.00|R8,500',
    'Essential Business website pricing remains unchanged'
);
select extensions.is(
    (select default_price::text || '|' || price_label
       from public.services where name='Website Design — Professional Business' and active),
    '13500.00|R13,500',
    'Professional Business website pricing remains unchanged'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || price_label
       from public.services where name='Website Design — Advanced Business' and active),
    'from|20000.00|From R20,000',
    'Advanced Business website starting price remains unchanged'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || price_label
       from public.services where name='E-commerce Website' and active),
    'from|19500.00|From R19,500',
    'E-commerce website starting price remains unchanged'
);
select extensions.ok(
    (select active is false from public.services where name='Website Design'),
    'the retired single Website Design service cannot be selected for new work'
);
select extensions.is(
    (select count(*)::integer
       from public.services
      where lower(name) = any (array[
        'logo','business identity kit','business card','letterhead','flyer / poster',
        'packaging','apparel','google business profile setup',
        'appointment / booking setup','website design','website design — launch page'
      ]::text[])
        and active = false),
    10,
    'ten legacy service aliases remain inactive while the original Launch Page package is restored'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || active::text
       from public.services where name='Google Business Profile Setup'),
    '700.00|500.00|900.00|R500–R900|false',
    'the legacy GBP service record is retained with its previous catalogue values and inactive state'
);
select extensions.is(
    (select service_id::text
       from public.invoice_items
      where id='99999999-9999-4999-8999-999999999973'),
    '99999999-9999-4999-8999-999999999989',
    'the pre-existing invoice item still points to its original legacy GBP service record'
);
select extensions.is(
    (select description || '|' || quantity::text || '|' || unit_price::text
       from public.invoice_items
      where id='99999999-9999-4999-8999-999999999973'),
    'Google Business Profile Setup|1.00|700.00',
    'the issued invoice description, quantity and unit price remain unchanged'
);
select extensions.is(
    (select default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || recurring_interval
       from public.services where name='Social Media Management'),
    '1500.00|1500.00|1500.00|R1,500 / month|monthly',
    'Social Media Management remains unchanged and outside the current repricing scope'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || recurring_interval
       from public.services where name='Starter Package' and active),
    'fixed|3499.00|3499.00|3499.00|R3,499|none',
    'Starter Package uses the fixed Phase 3 bundle price'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || recurring_interval
       from public.services where name='Launch Package' and active),
    'fixed|9499.00|9499.00|9499.00|R9,499|none',
    'Launch Package uses the fixed Phase 3 bundle price'
);
select extensions.is(
    (select pricing_type || '|' || default_price::text || '|' || minimum_price::text || '|' || maximum_price::text || '|' || price_label || '|' || recurring_interval
       from public.services where name='Growth Package' and active),
    'fixed|15499.00|15499.00|15499.00|R15,499|none',
    'Growth Package uses the fixed Phase 3 bundle price'
);
select extensions.is(
    (select count(*)::integer
       from public.services
      where active
        and name = any (array['Starter Package','Launch Package','Growth Package']::text[])),
    3,
    'all three business launch packages have one active admin catalogue record'
);
select extensions.ok(
    (select description like '%CIPC, statutory and other third-party charges are additional%'
       from public.services where name='Starter Package' and active),
    'Starter Package clarifies that CIPC and statutory charges are additional'
);
select extensions.ok(
    (select description like '%CIPC, statutory and other third-party charges are additional%'
       from public.services where name='Launch Package' and active),
    'Launch Package clarifies that CIPC and statutory charges are additional'
);
select extensions.ok(
    (select description like '%applicable CIPC, statutory and other third-party charges are additional%'
       from public.services where name='Growth Package' and active),
    'Growth Package clarifies that CIPC and statutory charges are additional'
);


select extensions.is(
    (select count(*)::integer
       from public.services
      where active
        and name = any (array[
            'Logo Design','Brand Identity Starter','Complete Brand Identity System',
            'Business Card Design','Business Letterhead Design','Flyer Design','Poster Design',
            'Packaging Design','Apparel Design','Company Registration','Google Business Profile',
            'Professional Email Setup','Digital Business Card / Link-in-Bio',
            'Appointment / Booking System','AI Customer Reply Setup','Review Collection System',
            'Website Design — Essentials','Website Design — Essentials Plus','Website Design — Launch Page','Website Design — Essential Business',
            'Website Design — Professional Business','Website Design — Advanced Business',
            'E-commerce Website','Basic Website Care','Managed Website & Digital Support'
        ]::text[])),
    25,
    'all 25 canonical public services have one active admin catalogue record'
);
select extensions.is(
    (select count(*)::integer
       from public.services
      where lower(name) = 'google business profile setup' and active),
    0,
    'only the new canonical GBP entry is available for new work'
);
select extensions.ok(
    exists (
        select 1 from pg_indexes
        where schemaname='public'
          and indexname='services_name_unique_idx'
    ),
    'the case-insensitive service-name uniqueness guard remains in place'
);

rollback;
