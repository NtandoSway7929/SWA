-- Bound client portal document actions and onboarding uploads by opaque portal token.
-- The raw token is never stored in the limiter table.

create table if not exists public.client_portal_action_rate_limits (
  token_hash text not null
    check (token_hash ~ '^[0-9a-f]{64}$'),
  action text not null
    check (action ~ '^[a-z0-9-]{1,64}$'),
  window_started_at timestamptz not null,
  hit_count integer not null default 0
    check (hit_count >= 0),
  expires_at timestamptz not null,
  constraint client_portal_action_rate_limits_pkey
    primary key (token_hash, action, window_started_at)
);

create index if not exists client_portal_action_rate_limits_expires_at_idx
  on public.client_portal_action_rate_limits (expires_at);

alter table public.client_portal_action_rate_limits enable row level security;

revoke all on table public.client_portal_action_rate_limits
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.client_portal_action_rate_limits
  to service_role;

create or replace function public.consume_client_portal_action_rate_limit(
  p_token_hash text,
  p_action text,
  p_limit integer,
  p_window_seconds integer default 60
)
returns table (
  allowed boolean,
  retry_after_seconds integer
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_window_started_at timestamptz;
  v_expires_at timestamptz;
  v_hit_count integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'A SHA-256 portal token hash is required.';
  end if;

  if p_action is null or p_action !~ '^[a-z0-9-]{1,64}$' then
    raise exception 'A valid portal action is required.';
  end if;

  if p_limit is null or p_limit < 1 or
     p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'The portal rate-limit policy is invalid.';
  end if;

  v_window_started_at := pg_catalog.to_timestamp(
    pg_catalog.floor(
      extract(epoch from v_now) / p_window_seconds
    ) * p_window_seconds
  );
  v_expires_at := v_window_started_at +
    pg_catalog.make_interval(secs => p_window_seconds);

  insert into public.client_portal_action_rate_limits as current_window (
    token_hash,
    action,
    window_started_at,
    hit_count,
    expires_at
  )
  values (
    p_token_hash,
    p_action,
    v_window_started_at,
    1,
    v_expires_at
  )
  on conflict (token_hash, action, window_started_at)
  do update
    set hit_count = current_window.hit_count + 1
  returning current_window.hit_count, current_window.expires_at
    into v_hit_count, v_expires_at;

  -- Retain only a short diagnostic window. Cleanup runs once when a new
  -- token/action window is created, not on every request.
  if v_hit_count = 1 then
    delete from public.client_portal_action_rate_limits
    where expires_at < v_now - interval '24 hours';
  end if;

  return query
    select
      v_hit_count <= p_limit,
      case
        when v_hit_count <= p_limit then 0
        else greatest(
          1,
          ceil(extract(epoch from (v_expires_at - pg_catalog.clock_timestamp())))::integer
        )
      end;
end;
$function$;

revoke all on function public.consume_client_portal_action_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_client_portal_action_rate_limit(text, text, integer, integer)
  to service_role;

-- This private bucket is shared by onboarding assets and client deliverables.
-- Match the browser/Edge Function ceiling and reject active SVG uploads.
do $migration$
begin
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
      'application/msword',
      'text/plain',
      'text/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ]::text[]
  where id = 'swayphics-client-files';

  if not found then
    raise exception 'The private swayphics-client-files bucket must exist before applying this migration.';
  end if;
end;
$migration$;
