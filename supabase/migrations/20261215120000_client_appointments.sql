-- Swayphics client appointments: private booking records and collision protection.
begin;
create extension if not exists btree_gist;

create table if not exists public.client_appointments (
  id uuid primary key default gen_random_uuid(),
  appointment_type text not null check (appointment_type in (
    'Discovery Call','Project Consultation','Existing Client Meeting','Project Review','Strategic Consultation'
  )),
  duration_minutes integer not null check (duration_minutes in (30,45,60)),
  client_name text not null check (char_length(trim(client_name)) between 2 and 100),
  client_email text not null check (client_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  client_whatsapp text not null check (char_length(trim(client_whatsapp)) between 7 and 30),
  project_notes text not null default '' check (char_length(project_notes) <= 1200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed','cancelled','rescheduled','calendar_sync_failed')),
  google_event_id text,
  confirmation_email_sent_at timestamptz,
  reminder_email_sent_at timestamptz,
  cancellation_token_hash text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_appointments_valid_interval check (ends_at > starts_at),
  constraint client_appointments_no_overlap exclude using gist (
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'confirmed')
);

create index if not exists client_appointments_starts_at_idx
  on public.client_appointments (starts_at) where status = 'confirmed';
create index if not exists client_appointments_email_idx
  on public.client_appointments (lower(client_email));

alter table public.client_appointments enable row level security;
revoke all on public.client_appointments from anon, authenticated;
grant all on public.client_appointments to service_role;

commit;
