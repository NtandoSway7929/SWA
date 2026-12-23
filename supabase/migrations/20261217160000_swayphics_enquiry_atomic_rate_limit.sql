-- Atomic rate limiting for the public Swayphics website enquiry endpoint.
-- Only HMAC identifiers are stored; the raw email address and client IP are not.

create table public.swayphics_enquiry_rate_limits (
  identifier_kind text not null
    check (identifier_kind in ('email', 'ip')),
  identifier_hash text not null
    check (identifier_hash ~ '^[a-f0-9]{64}$'),
  attempts integer not null default 1
    check (attempts >= 1),
  window_started_at timestamptz not null default now(),
  primary key (identifier_kind, identifier_hash)
);

create index swayphics_enquiry_rate_limits_window_started_at_idx
  on public.swayphics_enquiry_rate_limits (window_started_at);

alter table public.swayphics_enquiry_rate_limits enable row level security;

revoke all on table public.swayphics_enquiry_rate_limits
  from public, anon, authenticated;
grant all on table public.swayphics_enquiry_rate_limits to service_role;

comment on table public.swayphics_enquiry_rate_limits is
  'Short-lived HMAC-only identifiers used by the website enquiry Edge Function. Rows are removed after 24 hours.';

create or replace function public.consume_swayphics_enquiry_rate_limit(
  p_email_hash text,
  p_ip_hash text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.now();
  v_email_attempts integer;
  v_ip_attempts integer;
begin
  if p_email_hash is not null and p_email_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid email rate-limit identifier'
      using errcode = '22023';
  end if;

  if p_ip_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid IP rate-limit identifier'
      using errcode = '22023';
  end if;

  -- Opportunistic expiry bounds the retention of pseudonymous identifiers.
  delete from public.swayphics_enquiry_rate_limits
  where window_started_at < v_now - interval '24 hours';

  -- Preserve the existing limit: three valid-email submissions per 10 minutes.
  -- This upsert serializes concurrent attempts against the same email bucket.
  if p_email_hash is not null then
    insert into public.swayphics_enquiry_rate_limits (
      identifier_kind,
      identifier_hash,
      attempts,
      window_started_at
    )
    values ('email', p_email_hash, 1, v_now)
    on conflict (identifier_kind, identifier_hash)
    do update set
      attempts = case
        when public.swayphics_enquiry_rate_limits.window_started_at
          <= v_now - interval '10 minutes'
        then 1
        else public.swayphics_enquiry_rate_limits.attempts + 1
      end,
      window_started_at = case
        when public.swayphics_enquiry_rate_limits.window_started_at
          <= v_now - interval '10 minutes'
        then v_now
        else public.swayphics_enquiry_rate_limits.window_started_at
      end
    returning attempts into v_email_attempts;
  end if;

  -- Add an IP ceiling of ten attempts per 10 minutes. The email bucket is
  -- always consumed first, giving concurrent requests a consistent lock order.
  insert into public.swayphics_enquiry_rate_limits (
    identifier_kind,
    identifier_hash,
    attempts,
    window_started_at
  )
  values ('ip', p_ip_hash, 1, v_now)
  on conflict (identifier_kind, identifier_hash)
  do update set
    attempts = case
      when public.swayphics_enquiry_rate_limits.window_started_at
        <= v_now - interval '10 minutes'
      then 1
      else public.swayphics_enquiry_rate_limits.attempts + 1
    end,
    window_started_at = case
      when public.swayphics_enquiry_rate_limits.window_started_at
        <= v_now - interval '10 minutes'
      then v_now
      else public.swayphics_enquiry_rate_limits.window_started_at
    end
  returning attempts into v_ip_attempts;

  return
    (p_email_hash is null or v_email_attempts <= 3)
    and v_ip_attempts <= 10;
end;
$function$;

revoke all on function public.consume_swayphics_enquiry_rate_limit(text, text)
  from public, anon, authenticated;
grant execute on function public.consume_swayphics_enquiry_rate_limit(text, text)
  to service_role;

comment on function public.consume_swayphics_enquiry_rate_limit(text, text) is
  'Atomically consumes the 3-per-email and 10-per-IP, 10-minute website enquiry rate-limit buckets.';
