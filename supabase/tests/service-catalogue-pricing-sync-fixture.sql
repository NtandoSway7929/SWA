-- Production-shaped legacy catalogue fixture for service pricing synchronisation QA.
-- This runs against the disposable database created by quote-pricing-engine.yml only.

create unique index if not exists services_name_unique_idx
    on public.services (lower(name));

insert into public.services (
    id,name,description,category,pricing_type,default_price,
    minimum_price,maximum_price,price_label,recurring_interval,active
) values
    ('99999999-9999-4999-8999-999999999981','Logo','Custom logo design.','Branding','fixed',250,250,250,'R250','none',true),
    ('99999999-9999-4999-8999-999999999982','Business Identity Kit','Custom business identity package.','Branding','custom',null,null,null,'Custom quote','none',true),
    ('99999999-9999-4999-8999-999999999983','Company Registration','Company registration service including CIPC-related costs.','Business setup','fixed',500,500,500,'R500','none',true),
    ('99999999-9999-4999-8999-999999999984','Business Card','Professional business card design.','Business stationery','fixed',100,100,100,'R100','none',true),
    ('99999999-9999-4999-8999-999999999985','Letterhead','Professional business letterhead.','Business stationery','fixed',150,150,150,'R150','none',true),
    ('99999999-9999-4999-8999-999999999986','Apparel','Apparel design.','Design','range',75,50,100,'R50–R100','none',true),
    ('99999999-9999-4999-8999-999999999987','Flyer / Poster','Marketing flyer or poster design.','Design','range',200,150,250,'R150–R250','none',true),
    ('99999999-9999-4999-8999-999999999988','Packaging','Packaging design.','Design','fixed',150,150,150,'R150','none',true),
    ('99999999-9999-4999-8999-999999999989','Google Business Profile Setup','Google Business Profile setup.','Digital presence','range',700,500,900,'R500–R900','none',true),
    ('99999999-9999-4999-8999-999999999990','Professional Email Setup','Professional business email setup.','Digital presence','range',450,300,600,'R300–R600','none',true),
    ('99999999-9999-4999-8999-999999999991','Social Media Management','Social media management.','Marketing','fixed',1500,1500,1500,'R1,500 / month','monthly',true),
    ('99999999-9999-4999-8999-999999999992','Appointment / Booking Setup','Online appointment or booking setup.','Web & systems','range',900,600,1200,'R600–R1,200','none',true),
    ('99999999-9999-4999-8999-999999999993','Website Design','Website design and development.','Web & systems','from',1500,1500,null,'From R1,500','none',true),
    ('99999999-9999-4999-8999-999999999994','Website Design — Launch Page','One-page responsive website, up to six content sections.','Web & systems','fixed',4500,4500,4500,'R4,500','none',true),
    ('99999999-9999-4999-8999-999999999995','Website Design — Essential Business','Business website with up to five standard pages.','Web & systems','fixed',8500,8500,8500,'R8,500','none',true),
    ('99999999-9999-4999-8999-999999999996','Website Design — Professional Business','Business website with up to eight standard pages.','Web & systems','fixed',13500,13500,13500,'R13,500','none',true),
    ('99999999-9999-4999-8999-999999999997','Website Design — Advanced Business','Advanced business website with agreed integrations.','Web & systems','from',20000,20000,null,'From R20,000','none',true),
    ('99999999-9999-4999-8999-999999999998','E-commerce Website','Online store setup with catalogue and checkout.','Web & systems','from',19500,19500,null,'From R19,500','none',true);

insert into public.clients (id,business_name)
values ('99999999-9999-4999-8999-999999999971','Catalogue Sync QA Client');

insert into public.invoices (
    id,client_id,status,subtotal,total,amount_outstanding
) values (
    '99999999-9999-4999-8999-999999999972',
    '99999999-9999-4999-8999-999999999971',
    'sent',700,700,700
);

insert into public.invoice_items (
    id,invoice_id,service_id,description,quantity,unit_price
) values (
    '99999999-9999-4999-8999-999999999973',
    '99999999-9999-4999-8999-999999999972',
    '99999999-9999-4999-8999-999999999989',
    'Google Business Profile Setup',
    1,
    700
);
