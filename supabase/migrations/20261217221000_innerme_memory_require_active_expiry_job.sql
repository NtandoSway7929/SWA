-- Fail closed unless the scheduled expiry worker is enabled on its required cadence.
-- This is forward-only: existing memory tables and data are not altered.

CREATE OR REPLACE FUNCTION innerme_memory_private.expiry_job_is_ready()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM cron.job
    WHERE jobname = 'innerme-memory-expiry-daily'
      AND active IS TRUE
      AND schedule = '*/15 * * * *'
      AND command = 'SELECT innerme_memory_private.expire_due_entries();'
      AND database = pg_catalog.current_database()
      AND username = 'postgres'
  );
$function$;

REVOKE ALL ON FUNCTION innerme_memory_private.expiry_job_is_ready()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION innerme_memory_private.expiry_job_is_ready() TO postgres;

-- Move the previous service-only implementations out of the exposed public
-- schema. Public wrappers below preserve the existing RPC contracts while
-- adding a fail-closed active-schedule check.
ALTER FUNCTION public.innerme_memory_get_state(uuid)
  SET SCHEMA innerme_memory_private;
ALTER FUNCTION innerme_memory_private.innerme_memory_get_state(uuid)
  RENAME TO innerme_memory_get_state_before_job_health;

ALTER FUNCTION public.innerme_memory_grant_consent(uuid, boolean)
  SET SCHEMA innerme_memory_private;
ALTER FUNCTION innerme_memory_private.innerme_memory_grant_consent(uuid, boolean)
  RENAME TO innerme_memory_grant_consent_before_job_health;

ALTER FUNCTION public.innerme_memory_upsert_entry(uuid, text, text, text, text, boolean)
  SET SCHEMA innerme_memory_private;
ALTER FUNCTION innerme_memory_private.innerme_memory_upsert_entry(uuid, text, text, text, text, boolean)
  RENAME TO innerme_memory_upsert_entry_before_job_health;

ALTER FUNCTION public.innerme_memory_read_entries(uuid)
  SET SCHEMA innerme_memory_private;
ALTER FUNCTION innerme_memory_private.innerme_memory_read_entries(uuid)
  RENAME TO innerme_memory_read_entries_before_job_health;

REVOKE ALL ON FUNCTION innerme_memory_private.innerme_memory_get_state_before_job_health(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION innerme_memory_private.innerme_memory_grant_consent_before_job_health(uuid, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION innerme_memory_private.innerme_memory_upsert_entry_before_job_health(uuid, text, text, text, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION innerme_memory_private.innerme_memory_read_entries_before_job_health(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.innerme_memory_get_state(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_state jsonb;
  v_job_ready boolean;
BEGIN
  v_state := innerme_memory_private.innerme_memory_get_state_before_job_health(p_user_id);
  v_job_ready := innerme_memory_private.expiry_job_is_ready();

  RETURN pg_catalog.jsonb_set(
    v_state,
    ARRAY['policy', 'expiry_cleanup_scheduled'],
    pg_catalog.to_jsonb(v_job_ready),
    true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.innerme_memory_grant_consent(
  p_user_id uuid,
  p_explicit_user_confirmation boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF innerme_memory_private.expiry_job_is_ready() IS NOT TRUE THEN
    RAISE EXCEPTION 'Automated InnerMe memory expiry cleanup is unavailable.'
      USING ERRCODE = '55000';
  END IF;

  RETURN innerme_memory_private.innerme_memory_grant_consent_before_job_health(
    p_user_id,
    p_explicit_user_confirmation
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.innerme_memory_upsert_entry(
  p_user_id uuid,
  p_category text,
  p_memory_key text,
  p_memory_value text,
  p_source_surface text,
  p_explicit_user_confirmation boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF innerme_memory_private.expiry_job_is_ready() IS NOT TRUE THEN
    RAISE EXCEPTION 'Automated InnerMe memory expiry cleanup is unavailable.'
      USING ERRCODE = '55000';
  END IF;

  RETURN innerme_memory_private.innerme_memory_upsert_entry_before_job_health(
    p_user_id,
    p_category,
    p_memory_key,
    p_memory_value,
    p_source_surface,
    p_explicit_user_confirmation
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.innerme_memory_read_entries(p_user_id uuid)
RETURNS TABLE (
  entry_id uuid,
  category text,
  memory_key text,
  memory_value text,
  source_surface text,
  created_at timestamptz,
  expires_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF innerme_memory_private.expiry_job_is_ready() IS NOT TRUE THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    e.entry_id,
    e.category,
    e.memory_key,
    e.memory_value,
    e.source_surface,
    e.created_at,
    e.expires_at
  FROM innerme_memory_private.innerme_memory_read_entries_before_job_health(p_user_id) AS e;
END;
$function$;

REVOKE ALL ON FUNCTION public.innerme_memory_get_state(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_grant_consent(uuid, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_upsert_entry(uuid, text, text, text, text, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_read_entries(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.innerme_memory_get_state(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_grant_consent(uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_upsert_entry(uuid, text, text, text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_read_entries(uuid) TO service_role;

COMMENT ON FUNCTION innerme_memory_private.expiry_job_is_ready() IS
  'Returns true only when the private memory expiry worker is active in this database on the required 15-minute cadence with the expected command.';
