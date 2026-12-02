-- Minimal synthetic dependencies for the administrator client-document SQL block.
-- The disposable Supabase test stack supplies auth, storage.buckets and storage.objects.
-- business-assessment-evidence-baseline.sql supplies public.is_swayphics_admin().

create table public.clients (
    id uuid primary key
);

create table public.client_projects (
    id uuid primary key,
    client_id uuid not null references public.clients(id) on delete cascade
);

create table public.admin_users (
    user_id uuid primary key
);
