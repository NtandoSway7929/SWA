-- Minimal onboarding destination used by the prospect portal disposable database test.
begin;

alter table public.leads
    add column if not exists service_interest text;

create table if not exists public.client_onboarding (
    client_id uuid primary key references public.clients(id) on delete cascade,
    project_id uuid references public.client_projects(id) on delete set null,
    business_name text,
    contact_name text,
    email text,
    phone text,
    address text,
    operating_hours text,
    social_links text,
    services jsonb not null default '[]'::jsonb,
    daddy_deals_vouchers text,
    daddy_deals_terms text,
    voucher_redemption_process text,
    booking_system text,
    booking_process text,
    booking_rules text,
    booking_whatsapp text,
    about_business text,
    branding_notes text,
    asset_notes text,
    service_context jsonb not null default '{"version":1,"selected_services":[],"answers":{}}'::jsonb,
    status text not null default 'draft' check (status in ('draft','submitted')),
    submitted_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

commit;
