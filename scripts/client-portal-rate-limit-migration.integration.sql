\set ON_ERROR_STOP on

DO $test$
declare
  v_function_oid oid;
begin
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'client_portal_action_rate_limits'
      and c.relrowsecurity
  ) then
    raise exception 'Rate-limit table is missing or RLS is disabled.';
  end if;

  if has_table_privilege('anon', 'public.client_portal_action_rate_limits', 'SELECT')
     or has_table_privilege('anon', 'public.client_portal_action_rate_limits', 'INSERT')
     or has_table_privilege('anon', 'public.client_portal_action_rate_limits', 'UPDATE')
     or has_table_privilege('anon', 'public.client_portal_action_rate_limits', 'DELETE')
     or has_table_privilege('authenticated', 'public.client_portal_action_rate_limits', 'SELECT')
     or has_table_privilege('authenticated', 'public.client_portal_action_rate_limits', 'INSERT')
     or has_table_privilege('authenticated', 'public.client_portal_action_rate_limits', 'UPDATE')
     or has_table_privilege('authenticated', 'public.client_portal_action_rate_limits', 'DELETE') then
    raise exception 'The rate-limit table is accessible to anon or authenticated.';
  end if;

  if not has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'SELECT')
     or not has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'INSERT')
     or not has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'UPDATE')
     or not has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'DELETE') then
    raise exception 'service_role is missing a required rate-limit table privilege.';
  end if;

  if has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'TRUNCATE')
     or has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'REFERENCES')
     or has_table_privilege('service_role', 'public.client_portal_action_rate_limits', 'TRIGGER') then
    raise exception 'service_role has unnecessary table privileges.';
  end if;

  select p.oid into v_function_oid
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'consume_client_portal_action_rate_limit'
    and p.pronargs = 4;

  if v_function_oid is null then
    raise exception 'Rate-limit function is missing.';
  end if;

  if (select prosecdef from pg_proc where oid = v_function_oid) then
    raise exception 'Rate-limit function must be SECURITY INVOKER.';
  end if;

  if not exists (
    select 1 from pg_proc p
    where p.oid = v_function_oid
      and coalesce(p.proconfig, '{}'::text[]) @> array['search_path=""']
  ) then
    raise exception 'Rate-limit function must have an empty search_path.';
  end if;

  if has_function_privilege('anon', v_function_oid, 'EXECUTE')
     or has_function_privilege('authenticated', v_function_oid, 'EXECUTE')
     or not has_function_privilege('service_role', v_function_oid, 'EXECUTE') then
    raise exception 'Rate-limit function EXECUTE grants are incorrect.';
  end if;

  if (select b.public from storage.buckets b where b.id = 'swayphics-client-files') is distinct from false
     or (select b.file_size_limit from storage.buckets b where b.id = 'swayphics-client-files') <> 15728640
     or not (
       'application/pdf' = any(
         select unnest(b.allowed_mime_types)
         from storage.buckets b where b.id = 'swayphics-client-files'
       )
     )
     or (
       'image/svg+xml' = any(
         select unnest(b.allowed_mime_types)
         from storage.buckets b where b.id = 'swayphics-client-files'
       )
     ) then
    raise exception 'Private bucket restrictions are incorrect.';
  end if;
end;
$test$;

SET ROLE service_role;

DO $rate_test$
declare
  v_allowed boolean;
  v_retry_after integer;
  v_hash text := repeat('a', 64);
  v_action text := 'integration-test';
  i integer;
begin
  for i in 1..3 loop
    select allowed, retry_after_seconds
    into v_allowed, v_retry_after
    from public.consume_client_portal_action_rate_limit(v_hash, v_action, 3, 60);
    if not v_allowed or v_retry_after <> 0 then
      raise exception 'Rate-limit call % should have been allowed.', i;
    end if;
  end loop;

  select allowed, retry_after_seconds
  into v_allowed, v_retry_after
  from public.consume_client_portal_action_rate_limit(v_hash, v_action, 3, 60);

  if v_allowed or v_retry_after < 1 then
    raise exception 'Fourth rate-limit call should be rejected with Retry-After.';
  end if;
end;
$rate_test$;

RESET ROLE;

select 'client portal rate-limit migration integration checks passed' as result;
