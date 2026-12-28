-- SWAYPHICS INVOICING & BILLING
-- Run once in Supabase SQL Editor after the admin workspace SQL.
-- Creates the service catalogue, branded invoice records, invoice line items,
-- invoice settings, payment linkage, RLS, API grants and Realtime publication.

create sequence if not exists public.swayphics_invoice_number_seq
    start 1
    increment 1;

create or replace function public.next_swayphics_invoice_number()
returns text
language sql
volatile
as $$
    select
        'SWY-' ||
        to_char(current_date, 'YYYY') ||
        '-' ||
        lpad(nextval('public.swayphics_invoice_number_seq')::text, 4, '0');
$$;

create table if not exists public.services (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    description text,
    category text,
    pricing_type text not null default 'fixed'
        check (pricing_type in ('fixed','range','from','custom')),
    default_price numeric(12,2),
    minimum_price numeric(12,2),
    maximum_price numeric(12,2),
    price_label text,
    recurring_interval text not null default 'none'
        check (recurring_interval in ('none','monthly','yearly')),
    active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists services_active_idx
    on public.services(active);

create unique index if not exists services_name_unique_idx
    on public.services(lower(name));

create table if not exists public.invoice_settings (
    id smallint primary key default 1 check (id = 1),
    business_name text not null default 'Swayphics',
    slogan text,
    email text,
    phone text,
    website text,
    address text,
    bank_name text,
    account_name text,
    account_number text,
    account_type text,
    branch_code text,
    swift_bic text,
    payment_instructions text,
    vat_registered boolean not null default false,
    vat_number text,
    updated_at timestamptz not null default now()
);

alter table public.invoice_settings
    add column if not exists swift_bic text;

create table if not exists public.invoices (
    id uuid primary key default gen_random_uuid(),
    invoice_number text not null unique default (
        'SWY-' ||
        to_char(current_date, 'YYYY') ||
        '-' ||
        lpad(nextval('public.swayphics_invoice_number_seq')::text, 4, '0')
    ),
    client_id uuid not null references public.clients(id) on delete restrict,
    project_id uuid references public.client_projects(id) on delete set null,
    issue_date date not null default current_date,
    due_date date,
    status text not null default 'draft'
        check (status in ('draft','sent','partially paid','paid','overdue','cancelled')),
    archived boolean not null default false,
    archived_at timestamptz,
    currency text not null default 'ZAR',
    subtotal numeric(12,2) not null default 0,
    discount numeric(12,2) not null default 0,
    vat_rate numeric(5,2) not null default 0,
    vat_amount numeric(12,2) not null default 0,
    total numeric(12,2) not null default 0,
    notes text,
    email_status text not null default 'not sent'
        check (email_status in ('not sent','sending','sent','failed')),
    sent_at timestamptz,
    email_id text,
    email_error text,
    created_by uuid references public.admin_users(user_id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists invoices_client_idx
    on public.invoices(client_id);

create index if not exists invoices_status_idx
    on public.invoices(status);

create index if not exists invoices_created_idx
    on public.invoices(created_at desc);

create index if not exists invoices_archived_idx
    on public.invoices(archived, created_at desc);

create table if not exists public.invoice_items (
    id uuid primary key default gen_random_uuid(),
    invoice_id uuid not null references public.invoices(id) on delete cascade,
    service_id uuid references public.services(id) on delete set null,
    description text not null,
    quantity numeric(10,2) not null default 1 check (quantity > 0),
    unit_price numeric(12,2) not null default 0 check (unit_price >= 0),
    line_total numeric(12,2)
        generated always as (quantity * unit_price) stored,
    created_at timestamptz not null default now()
);

create index if not exists invoice_items_invoice_idx
    on public.invoice_items(invoice_id);

alter table public.payments
    add column if not exists invoice_id uuid
    references public.invoices(id)
    on delete set null;

create index if not exists payments_invoice_idx
    on public.payments(invoice_id);

insert into public.invoice_settings (
    id,
    business_name,
    slogan,
    email,
    website
)
values (
    1,
    'Swayphics',
    'EMPOWERING THROUGH DESIGN',
    'info@swayphics.co.za',
    'https://swayphics.co.za'
)
on conflict (id) do nothing;

insert into public.services (
    name,
    description,
    category,
    pricing_type,
    default_price,
    minimum_price,
    maximum_price,
    price_label,
    recurring_interval,
    active
)
values
    ('Logo', 'Custom logo design.', 'Branding', 'fixed', 250, 250, 250, 'R250', 'none', true),
    ('Flyer / Poster', 'Marketing flyer or poster design.', 'Design', 'range', 200, 150, 250, 'R150–R250', 'none', true),
    ('Letterhead', 'Professional business letterhead.', 'Business stationery', 'fixed', 150, 150, 150, 'R150', 'none', true),
    ('Company Registration', 'Administrative assistance through the applicable CIPC process. The service fee excludes CIPC, statutory and other third-party charges, confirmed before submission.', 'Business Systems', 'range', 800, 650, 950, 'R650–R950', 'none', true),
    ('Business Identity Kit', 'Custom business identity package.', 'Branding', 'custom', null, null, null, 'Custom quote', 'none', true),
    ('Packaging', 'Packaging design.', 'Design', 'fixed', 150, 150, 150, 'R150', 'none', true),
    ('Apparel', 'Apparel design.', 'Design', 'range', 75, 50, 100, 'R50–R100', 'none', true),
    ('Business Card', 'Professional business card design.', 'Business stationery', 'fixed', 100, 100, 100, 'R100', 'none', true),
    ('Social Media Management', 'Social media management.', 'Marketing', 'fixed', 500, 500, 500, 'R500 / month', 'monthly', true),
    ('Google Business Profile Setup', 'Google Business Profile setup.', 'Digital presence', 'range', 700, 500, 900, 'R500–R900', 'none', true),
    ('Professional Email Setup', 'Professional business email setup.', 'Digital presence', 'range', 450, 300, 600, 'R300–R600', 'none', true),
    ('Appointment / Booking Setup', 'Online appointment or booking setup.', 'Web & systems', 'range', 900, 600, 1200, 'R600–R1200', 'none', true)
on conflict do nothing;

-- Website packages have their own catalogue entries so the invoice and quote
-- builders can select the correct package and starting price independently.
insert into public.services (
    name,
    description,
    category,
    pricing_type,
    default_price,
    minimum_price,
    maximum_price,
    price_label,
    recurring_interval,
    active
)
values
    ('Website Design — Essentials', 'One-page responsive website with up to five content sections, direct contact links and basic on-page SEO. The client supplies approved text, logo and images.', 'Digital Presence', 'fixed', 1950, 1950, 1950, 'R1,950', 'none', true),
    ('Website Design — Essentials Plus', 'Complete Essentials Plus package: R2,950 total for up to three standard responsive pages, typically Home, Services and Contact, with a straightforward consistent layout, direct contact/social links and basic SEO. The client supplies the final approved copy, logo and images. This is a standard multi-page presence; conversion strategy, copywriting, enquiry forms and advanced integrations are excluded. Select this instead of, not in addition to, Website Design — Essentials.', 'Digital Presence', 'fixed', 2950, 2950, 2950, 'R2,950', 'none', true),
    ('Website Design — Essential Business', 'Business website with up to five standard pages.', 'Web & systems', 'fixed', 8500, 8500, 8500, 'R8,500', 'none', true),
    ('Website Design — Professional Business', 'Business website with up to eight standard pages, dedicated service pages and a portfolio or gallery section.', 'Web & systems', 'fixed', 13500, 13500, 13500, 'R13,500', 'none', true),
    ('Website Design — Advanced Business', 'Advanced business website with up to twelve standard pages, tailored layouts and agreed integrations.', 'Web & systems', 'from', 20000, 20000, null, 'From R20,000', 'none', true),
    ('E-commerce Website', 'Online store setup with catalogue, cart, checkout and up to ten initial product listings.', 'Web & systems', 'from', 19500, 19500, null, 'From R19,500', 'none', true)
on conflict (lower(name)) do update
set description = excluded.description,
    category = excluded.category,
    pricing_type = excluded.pricing_type,
    default_price = excluded.default_price,
    minimum_price = excluded.minimum_price,
    maximum_price = excluded.maximum_price,
    price_label = excluded.price_label,
    recurring_interval = excluded.recurring_interval,
    active = true,
    updated_at = now();

-- Keep the former single Website Design service for historical references,
-- but prevent it from appearing in new quotes or invoices.
update public.services
   set active = false,
       updated_at = now()
 where lower(name) = 'website design'
   and active is distinct from false;

-- Website Design — Launch Page remains an active package alongside Essentials and Essentials Plus.

alter table public.services enable row level security;
alter table public.invoice_settings enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;

grant usage on schema public to authenticated;

grant usage, select on sequence public.swayphics_invoice_number_seq to authenticated;

grant select on table public.services to authenticated;
grant insert, update, delete on table public.services to authenticated;

grant select, update on table public.invoice_settings to authenticated;

grant select, insert, update, delete on table public.invoices to authenticated;
grant select, insert, update, delete on table public.invoice_items to authenticated;

grant all privileges on table public.services to service_role;
grant all privileges on table public.invoice_settings to service_role;
grant all privileges on table public.invoices to service_role;
grant all privileges on table public.invoice_items to service_role;

-- Backend invoice generation also reads the related client/project records.
grant all privileges on table public.clients to service_role;
grant all privileges on table public.client_projects to service_role;

grant select, update on table public.payments to authenticated;

drop policy if exists "Swayphics admins can view services" on public.services;
create policy "Swayphics admins can view services"
on public.services
for select
to authenticated
using (public.is_swayphics_admin());

drop policy if exists "Swayphics owners can create services" on public.services;
create policy "Swayphics owners can create services"
on public.services
for insert
to authenticated
with check (public.is_swayphics_owner());

drop policy if exists "Swayphics owners can update services" on public.services;
create policy "Swayphics owners can update services"
on public.services
for update
to authenticated
using (public.is_swayphics_owner())
with check (public.is_swayphics_owner());

drop policy if exists "Swayphics owners can delete services" on public.services;
create policy "Swayphics owners can delete services"
on public.services
for delete
to authenticated
using (public.is_swayphics_owner());

drop policy if exists "Swayphics admins can view invoice settings" on public.invoice_settings;
create policy "Swayphics admins can view invoice settings"
on public.invoice_settings
for select
to authenticated
using (public.is_swayphics_admin());

drop policy if exists "Swayphics owners can update invoice settings" on public.invoice_settings;
create policy "Swayphics owners can update invoice settings"
on public.invoice_settings
for update
to authenticated
using (public.is_swayphics_owner())
with check (public.is_swayphics_owner());

drop policy if exists "Swayphics admins can manage invoices" on public.invoices;
create policy "Swayphics admins can manage invoices"
on public.invoices
for all
to authenticated
using (public.is_swayphics_admin())
with check (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can manage invoice items" on public.invoice_items;
create policy "Swayphics admins can manage invoice items"
on public.invoice_items
for all
to authenticated
using (
    public.is_swayphics_admin()
    and exists (
        select 1
        from public.invoices
        where invoices.id = invoice_items.invoice_id
    )
)
with check (
    public.is_swayphics_admin()
    and exists (
        select 1
        from public.invoices
        where invoices.id = invoice_items.invoice_id
    )
);

