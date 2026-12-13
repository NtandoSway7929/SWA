create table public.leads (
 id uuid primary key default gen_random_uuid(), business_name text, contact_name text,
 email text, phone text, service_interest text, source text, status text,
 assigned_to uuid, notes text, created_at timestamptz not null default now()
);
create table public.website_enquiries (
 id uuid primary key default gen_random_uuid(), name text, email text, phone text,
 business_name text, service text, message text, converted_lead_id uuid references public.leads(id), status text not null default 'new', created_at timestamptz not null default now()
);
create or replace function public.is_swayphics_admin()
returns boolean language sql stable set search_path = ''
as $$ select auth.uid() is not null; $$;
grant execute on function public.is_swayphics_admin() to authenticated;
