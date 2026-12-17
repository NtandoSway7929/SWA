begin;

create table if not exists public.client_portal_action_rate_limits (
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  action text not null check (action in ('documents-list', 'document-url', 'invoice-pdf', 'upload-assets')),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (token_hash, action, window_started_at)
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
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window_started_at timestamptz;
  v_count integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid token hash';
  end if;
  if p_action is null or p_action not in ('documents-list', 'document-url', 'invoice-pdf', 'upload-assets') then
    raise exception 'invalid portal action';
  end if;
  if p_limit is null or p_window_seconds is null
     or p_limit < 1 or p_limit > 100
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate limit parameters';
  end if;

  v_window_started_at := to_timestamp(
    floor(extract(epoch from v_now) / p_window_seconds) * p_window_seconds
  );

  delete from public.client_portal_action_rate_limits
  where window_started_at < v_now - interval '1 day';

  insert into public.client_portal_action_rate_limits (
    token_hash, action, window_started_at, request_count
  )
  values (p_token_hash, p_action, v_window_started_at, 1)
  on conflict (token_hash, action, window_started_at)
  do update set request_count = public.client_portal_action_rate_limits.request_count + 1
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_client_portal_action_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_client_portal_action_rate_limit(text, text, integer, integer)
  to service_role;

do $$
begin
  if not exists (
    select 1 from storage.buckets where id = 'swayphics-client-files'
  ) then
    raise exception 'Expected private swayphics-client-files bucket was not found.';
  end if;

  update storage.buckets
  set file_size_limit = 15728640,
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
end;
$$;

commit;
