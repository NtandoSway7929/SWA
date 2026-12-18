begin;
create table if not exists public.newsletter_subscribers (
 id uuid primary key default gen_random_uuid(),
 email text not null unique,
 status text not null default 'pending' check(status in ('pending','active','unsubscribed')),
 source text not null check(source in ('homepage','insights','article')),
 source_path text check(source_path is null or char_length(source_path)<=240),
 consent_text text not null check(char_length(consent_text) between 20 and 500),
 consent_at timestamptz not null default now(),
 unsubscribe_token_hash text,
 last_email_sent_at timestamptz,
 unsubscribed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint newsletter_subscribers_email_lowercase check(email=lower(btrim(email))),
 constraint newsletter_subscribers_email_format check(email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 constraint newsletter_active_has_token check(status='unsubscribed' or unsubscribe_token_hash is not null)
);
create index if not exists newsletter_subscribers_status_created_idx on public.newsletter_subscribers(status,created_at desc);
alter table public.newsletter_subscribers enable row level security;
revoke all on public.newsletter_subscribers from public,anon,authenticated;
grant all on public.newsletter_subscribers to service_role;
comment on table public.newsletter_subscribers is 'Separate permission-based mailing list for The Swayphics Edit. Public access is denied; the newsletter Edge Function uses service_role.';
commit;