-- Align the admin quote and invoice service catalogue with the approved public service prices.
-- Historical invoice_items and quote_items remain immutable snapshots. Legacy service rows
-- are retained (not deleted); old GBP rows keep their historic values and are simply retired
-- from the selectable catalogue so that future work uses the canonical service name.

begin;

update public.services
   set active = false,
       updated_at = now()
 where lower(name) = any (array[
    'logo',
    'business identity kit',
    'business card',
    'letterhead',
    'flyer / poster',
    'packaging',
    'apparel',
    'google business profile setup',
    'appointment / booking setup',
    'website design'
 ]::text[]);

create temporary table _swayphics_service_catalogue_sync (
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

insert into _swayphics_service_catalogue_sync (
    name, description, category, pricing_type, default_price,
    minimum_price, maximum_price, price_label, recurring_interval
) values
    ('Logo Design',
     'Custom logo design developed around the business, audience and agreed uses.',
     'Brand & Creative Design','range',2150,1800,2500,'R1,800–R2,500','none'),
    ('Brand Identity Starter',
     'A focused identity foundation with a logo suite, colour palette, typography, basic brand guide and selected stationery assets.',
     'Brand & Creative Design','range',5500,4500,6500,'R4,500–R6,500','none'),
    ('Complete Brand Identity System',
     'A developed identity system with logo variations, supporting visual elements, usage guidelines and selected applications. Discovery and strategy scope is agreed before work begins.',
     'Brand & Creative Design','range',11500,8000,15000,'R8,000–R15,000','none'),
    ('Business Card Design',
     'A considered business card layout that presents the brand and contact details clearly.',
     'Brand & Creative Design','range',550,450,650,'R450–R650','none'),
    ('Business Letterhead Design',
     'A branded document layout for quotes, invoices, proposals and business correspondence.',
     'Brand & Creative Design','range',450,350,550,'R350–R550','none'),
    ('Flyer Design',
     'A promotional layout that organises the message, key details and next action for print or digital use.',
     'Brand & Creative Design','range',675,500,850,'R500–R850','none'),
    ('Poster Design',
     'A visual layout for events, campaigns and promotions, designed around the message and viewing context.',
     'Brand & Creative Design','range',825,650,1000,'R650–R1,000','none'),
    ('Packaging Design',
     'Packaging graphics and artwork prepared for the agreed format and production requirements.',
     'Brand & Creative Design','from',1500,1500,null,'From R1,500','none'),
    ('Apparel Design',
     'Artwork for branded apparel such as t-shirts, hoodies, caps and uniforms. Garments and production are separate.',
     'Brand & Creative Design','range',675,450,900,'R450–R900','none'),
    ('Company Registration',
     'Administrative assistance with the applicable CIPC registration process.',
     'Business Systems','fixed',500,500,500,'R500','none'),
    ('Google Business Profile',
     'One-time setup and optimisation of an eligible Google Business Profile.',
     'Digital Presence','range',1200,900,1500,'R900–R1,500','none'),
    ('Professional Email Setup',
     'Branded business email configuration and professional email signature setup.',
     'Digital Presence','range',650,450,850,'R450–R850','none'),
    ('Digital Business Card / Link-in-Bio',
     'A branded digital profile that brings key business links and contact details together.',
     'Digital Presence','range',650,450,850,'R450–R850','none'),
    ('Appointment / Booking System',
     'Booking system setup with the agreed appointment flow, confirmations and reminders.',
     'Business Systems','range',2250,1500,3000,'R1,500–R3,000','none'),
    ('AI Customer Reply Setup',
     'Configured AI-assisted customer replies and agreed response workflows.',
     'Business Systems','range',3500,2500,4500,'R2,500–R4,500','none'),
    ('Review Collection System',
     'A structured process that helps customers share genuine feedback and reviews.',
     'Business Systems','range',1175,850,1500,'R850–R1,500','none'),
    ('Website Design — Launch Page',
     'One-page responsive website, up to six content sections.',
     'Digital Presence','fixed',4500,4500,4500,'R4,500','none'),
    ('Website Design — Essential Business',
     'Business website with up to five standard pages.',
     'Digital Presence','fixed',8500,8500,8500,'R8,500','none'),
    ('Website Design — Professional Business',
     'Business website with up to eight standard pages, dedicated service pages and a portfolio or gallery section.',
     'Digital Presence','fixed',13500,13500,13500,'R13,500','none'),
    ('Website Design — Advanced Business',
     'Advanced business website with up to twelve standard pages, tailored layouts and agreed integrations.',
     'Digital Presence','from',20000,20000,null,'From R20,000','none'),
    ('E-commerce Website',
     'Online store setup with catalogue, cart, checkout and up to ten initial product listings.',
     'Digital Presence','from',19500,19500,null,'From R19,500','none'),
    ('Basic Website Care',
     'Routine website upkeep and agreed minor maintenance for an existing website.',
     'Ongoing Digital Support','range',825,650,1000,'R650–R1,000/month','monthly'),
    ('Managed Website & Digital Support',
     'Broader ongoing website support and agreed assistance with selected digital touchpoints.',
     'Ongoing Digital Support','range',1875,1250,2500,'R1,250–R2,500/month','monthly');

-- Synchronise canonical catalogue records in place. Existing invoice and quote line items
-- keep their recorded descriptions, unit prices, quantities and service references.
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
  from _swayphics_service_catalogue_sync as catalogue
 where lower(service.name) = lower(catalogue.name);

-- Insert only services that do not already exist. The lower(name) unique index remains
-- the final duplicate guard if an owner-created canonical service already exists.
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
from _swayphics_service_catalogue_sync as catalogue
where not exists (
    select 1
      from public.services as existing
     where lower(existing.name) = lower(catalogue.name)
);

commit;
