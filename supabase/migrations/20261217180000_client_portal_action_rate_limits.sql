begin;

create table if not exists public.client_portal_action_rate_limits (
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  action text not null check (action in ('upload_onboarding_assets', 'client_portal_documents')),
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (token_hash, action)
);

alter table public.client_portal_action_rate_limits enable row level security;
revoke all on table public.client_portal_action_rate_limits from public, anon, authenticated;
grant all on table public.client_portal_action_rate_limits to service_role;

create or replace function public.consume_client_portal_action_rate_limit(
  p_token_hash text,
  p_action text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_attempts integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid token identifier';
  end if;
  if p_action not in ('upload_onboarding_assets', 'client_portal_documents') then
    raise exception 'Invalid client portal action';
  end if;
  if p_limit < 1 or p_limit > 100 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.client_portal_action_rate_limits as current_limit (
    token_hash, action, window_started_at, attempts, updated_at
  )
  values (p_token_hash, p_action, v_now, 1, v_now)
  on conflict (token_hash, action) do update
  set
    window_started_at = case
      when current_limit.window_started_at <= v_now - pg_catalog.make_interval(secs => p_window_seconds)
        then v_now
      else current_limit.window_started_at
    end,
    attempts = case
      when current_limit.window_started_at <= v_now - pg_catalog.make_interval(secs => p_window_seconds)
        then 1
      else current_limit.attempts + 1
    end,
    updated_at = v_now
  returning attempts into v_attempts;

  delete from public.client_portal_action_rate_limits
  where updated_at < v_now - interval '30 days';

  return v_attempts <= p_limit;
end;
$function$;

revoke all on function public.consume_client_portal_action_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_client_portal_action_rate_limit(text, text, integer, integer)
  to service_role;

update storage.buckets
set
  file_size_limit = 15728640,
  allowed_mime_types = array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/zip',
    'application/x-zip-compressed',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword'
  ]::text[]
where id = 'swayphics-client-files';

commit;
