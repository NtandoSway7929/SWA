
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

CREATE SCHEMA IF NOT EXISTS innerme_memory_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA innerme_memory_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA innerme_memory_private TO postgres;

CREATE TABLE innerme_memory_private.release_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton IS TRUE),
  policy_version text NOT NULL,
  notice_version text,
  approved boolean NOT NULL DEFAULT false,
  retention_days smallint,
  approved_at timestamptz,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT innerme_memory_release_policy_retention_check
    CHECK (retention_days IS NULL OR retention_days BETWEEN 1 AND 365),
  CONSTRAINT innerme_memory_release_policy_approval_check
    CHECK (
      approved IS FALSE
      OR (
        notice_version IS NOT NULL
        AND pg_catalog.length(pg_catalog.btrim(notice_version)) BETWEEN 1 AND 80
        AND retention_days BETWEEN 1 AND 365
        AND approved_at IS NOT NULL
        AND approved_by IS NOT NULL
      )
    )
);

INSERT INTO innerme_memory_private.release_policy (
  singleton, policy_version, notice_version, approved, retention_days
)
VALUES (true, '2026-12-v1', NULL, false, NULL);

CREATE TABLE innerme_memory_private.consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose = 'persistent_innerme_memory'),
  policy_version text NOT NULL,
  notice_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('granted', 'revoked', 'expired')),
  granted_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT innerme_memory_consent_expiry_check CHECK (expires_at > granted_at),
  CONSTRAINT innerme_memory_consent_revocation_check CHECK (
    (status = 'revoked' AND revoked_at IS NOT NULL)
    OR (status IN ('granted', 'expired') AND revoked_at IS NULL)
  )
);

CREATE UNIQUE INDEX innerme_memory_one_active_consent_per_user
  ON innerme_memory_private.consents (user_id)
  WHERE status = 'granted';

CREATE INDEX innerme_memory_consents_expiry_idx
  ON innerme_memory_private.consents (expires_at)
  WHERE status = 'granted';

CREATE TABLE innerme_memory_private.entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_id uuid NOT NULL REFERENCES innerme_memory_private.consents(id) ON DELETE CASCADE,
  category text NOT NULL,
  memory_key text NOT NULL,
  memory_value text NOT NULL,
  source_surface text NOT NULL
    CHECK (source_surface IN ('website', 'insights', 'booking', 'admin')),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT innerme_memory_entry_key_check CHECK (
    (category = 'response_preference' AND memory_key IN (
      'communication_style', 'preferred_format', 'response_length',
      'preferred_language', 'preferred_currency', 'business_stage'
    ))
    OR
    (category = 'business_context' AND memory_key IN (
      'business_industry', 'business_goal', 'primary_market'
    ))
  ),
  CONSTRAINT innerme_memory_entry_value_size_check CHECK (
    pg_catalog.length(pg_catalog.btrim(memory_value)) BETWEEN 1 AND 160
    AND pg_catalog.octet_length(pg_catalog.btrim(memory_value)) <= 512
    AND memory_value !~ '[[:cntrl:]]'
  ),
  CONSTRAINT innerme_memory_entry_value_identifier_check CHECK (
    memory_value !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
    AND memory_value !~* E'(\\+?[0-9][0-9[:space:]().-]{7,}[0-9])'
    AND memory_value !~ '(^|[^0-9])[0-9]{8,}([^0-9]|$)'
  ),
  CONSTRAINT innerme_memory_entry_value_sensitive_check CHECK (
    memory_value !~* '(password|passphrase|security answer|api[ _-]?key|secret key|access token|refresh token|bearer token|credit card|debit card|cvv|cvc|bank account|account number|identity number|passport number|medical diagnosis|medical condition|medication|mental health|sexual orientation|religious belief|political affiliation|trade union|racial origin|ethnicity|biometric)'
  )
);

CREATE UNIQUE INDEX innerme_memory_user_category_key
  ON innerme_memory_private.entries (user_id, category, memory_key);

CREATE INDEX innerme_memory_entries_expiry_idx
  ON innerme_memory_private.entries (expires_at);

ALTER TABLE innerme_memory_private.release_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE innerme_memory_private.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE innerme_memory_private.entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  innerme_memory_private.release_policy,
  innerme_memory_private.consents,
  innerme_memory_private.entries
FROM PUBLIC, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA innerme_memory_private
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION innerme_memory_private.expire_due_entries()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_expired_consents integer := 0;
  v_deleted_entries integer := 0;
BEGIN
  UPDATE innerme_memory_private.consents
  SET status = 'expired'
  WHERE status = 'granted'
    AND expires_at <= pg_catalog.now();
  GET DIAGNOSTICS v_expired_consents = ROW_COUNT;

  DELETE FROM innerme_memory_private.entries AS e
  WHERE e.expires_at <= pg_catalog.now()
     OR NOT EXISTS (
       SELECT 1
       FROM innerme_memory_private.consents AS c
       WHERE c.id = e.consent_id
         AND c.user_id = e.user_id
         AND c.status = 'granted'
         AND c.expires_at > pg_catalog.now()
     );
  GET DIAGNOSTICS v_deleted_entries = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'expired_consents', v_expired_consents,
    'deleted_entries', v_deleted_entries,
    'completed_at', pg_catalog.clock_timestamp()
  );
END;
$function$;

REVOKE ALL ON FUNCTION innerme_memory_private.expire_due_entries() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION innerme_memory_private.expire_due_entries() TO postgres;

DO $schedule_innerme_memory_expiry$
DECLARE
  v_job_id bigint;
BEGIN
  FOR v_job_id IN
    SELECT jobid FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'innerme-memory-expiry-daily',
    '15 2 * * *',
    'SELECT innerme_memory_private.expire_due_entries();'
  );
END;
$schedule_innerme_memory_expiry$;

CREATE OR REPLACE FUNCTION public.innerme_memory_get_state(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_policy innerme_memory_private.release_policy%ROWTYPE;
  v_consent innerme_memory_private.consents%ROWTYPE;
  v_cleanup_scheduled boolean := false;
  v_entry_count integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A validated user ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_policy
  FROM innerme_memory_private.release_policy
  WHERE singleton IS TRUE;

  SELECT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily'
  ) INTO v_cleanup_scheduled;

  SELECT * INTO v_consent
  FROM innerme_memory_private.consents
  WHERE user_id = p_user_id
  ORDER BY granted_at DESC
  LIMIT 1;

  SELECT pg_catalog.count(*)::integer INTO v_entry_count
  FROM innerme_memory_private.entries
  WHERE user_id = p_user_id
    AND expires_at > pg_catalog.now();

  RETURN pg_catalog.jsonb_build_object(
    'policy', pg_catalog.jsonb_build_object(
      'policy_version', v_policy.policy_version,
      'notice_version', v_policy.notice_version,
      'approved', v_policy.approved,
      'retention_days', v_policy.retention_days,
      'expiry_cleanup_scheduled', v_cleanup_scheduled
    ),
    'consent', CASE
      WHEN v_consent.id IS NULL THEN NULL
      ELSE pg_catalog.jsonb_build_object(
        'id', v_consent.id,
        'user_id', v_consent.user_id,
        'purpose', v_consent.purpose,
        'policy_version', v_consent.policy_version,
        'notice_version', v_consent.notice_version,
        'status', v_consent.status,
        'granted_at', v_consent.granted_at,
        'expires_at', v_consent.expires_at,
        'revoked_at', v_consent.revoked_at
      )
    END,
    'active_entry_count', v_entry_count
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
DECLARE
  v_policy innerme_memory_private.release_policy%ROWTYPE;
  v_consent innerme_memory_private.consents%ROWTYPE;
  v_expiry timestamptz;
  v_cleanup_scheduled boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A validated user ID is required.' USING ERRCODE = '22023';
  END IF;
  IF p_explicit_user_confirmation IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Explicit user confirmation is required.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  SELECT * INTO v_policy
  FROM innerme_memory_private.release_policy
  WHERE singleton IS TRUE
  FOR SHARE;

  IF NOT FOUND
     OR v_policy.approved IS NOT TRUE
     OR v_policy.notice_version IS NULL
     OR v_policy.retention_days NOT BETWEEN 1 AND 365
     OR v_policy.policy_version <> '2026-12-v1'
  THEN
    RAISE EXCEPTION 'InnerMe memory policy has not been approved for release.'
      USING ERRCODE = '55000';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily'
  ) INTO v_cleanup_scheduled;

  IF v_cleanup_scheduled IS NOT TRUE THEN
    RAISE EXCEPTION 'Automated InnerMe memory expiry cleanup is unavailable.'
      USING ERRCODE = '55000';
  END IF;

  UPDATE innerme_memory_private.consents
  SET status = 'expired'
  WHERE user_id = p_user_id
    AND status = 'granted'
    AND (
      expires_at <= pg_catalog.now()
      OR policy_version <> v_policy.policy_version
      OR notice_version <> v_policy.notice_version
    );

  SELECT * INTO v_consent
  FROM innerme_memory_private.consents
  WHERE user_id = p_user_id
    AND status = 'granted'
    AND expires_at > pg_catalog.now()
    AND policy_version = v_policy.policy_version
    AND notice_version = v_policy.notice_version
  ORDER BY granted_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'consent_id', v_consent.id,
      'status', v_consent.status,
      'policy_version', v_consent.policy_version,
      'notice_version', v_consent.notice_version,
      'granted_at', v_consent.granted_at,
      'expires_at', v_consent.expires_at
    );
  END IF;

  v_expiry := pg_catalog.now() + pg_catalog.make_interval(days => v_policy.retention_days);

  INSERT INTO innerme_memory_private.consents (
    user_id, purpose, policy_version, notice_version, status, granted_at, expires_at
  )
  VALUES (
    p_user_id,
    'persistent_innerme_memory',
    v_policy.policy_version,
    v_policy.notice_version,
    'granted',
    pg_catalog.now(),
    v_expiry
  )
  RETURNING * INTO v_consent;

  RETURN pg_catalog.jsonb_build_object(
    'consent_id', v_consent.id,
    'status', v_consent.status,
    'policy_version', v_consent.policy_version,
    'notice_version', v_consent.notice_version,
    'granted_at', v_consent.granted_at,
    'expires_at', v_consent.expires_at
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
DECLARE
  v_policy innerme_memory_private.release_policy%ROWTYPE;
  v_consent innerme_memory_private.consents%ROWTYPE;
  v_entry_id uuid;
  v_existing_count integer;
  v_value text := pg_catalog.btrim(coalesce(p_memory_value, ''));
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A validated user ID is required.' USING ERRCODE = '22023';
  END IF;
  IF p_explicit_user_confirmation IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Explicit user confirmation is required.' USING ERRCODE = '22023';
  END IF;
  IF p_category NOT IN ('response_preference', 'business_context') THEN
    RAISE EXCEPTION 'Memory category is not allowed.' USING ERRCODE = '22023';
  END IF;
  IF p_source_surface NOT IN ('website', 'insights', 'booking', 'admin') THEN
    RAISE EXCEPTION 'Memory source surface is not allowed.' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.length(v_value) NOT BETWEEN 1 AND 160
     OR pg_catalog.octet_length(v_value) > 512
     OR v_value ~ '[[:cntrl:]]'
  THEN
    RAISE EXCEPTION 'Memory value size or format is not allowed.' USING ERRCODE = '22023';
  END IF;
  IF v_value ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
     OR v_value ~* E'(\\+?[0-9][0-9[:space:]().-]{7,}[0-9])'
     OR v_value ~ '(^|[^0-9])[0-9]{8,}([^0-9]|$)'
     OR v_value ~* '(password|passphrase|security answer|api[ _-]?key|secret key|access token|refresh token|bearer token|credit card|debit card|cvv|cvc|bank account|account number|identity number|passport number|medical diagnosis|medical condition|medication|mental health|sexual orientation|religious belief|political affiliation|trade union|racial origin|ethnicity|biometric)'
  THEN
    RAISE EXCEPTION 'Memory value contains a disallowed identifier or sensitive category.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    (p_category = 'response_preference' AND p_memory_key IN (
      'communication_style', 'preferred_format', 'response_length',
      'preferred_language', 'preferred_currency', 'business_stage'
    ))
    OR
    (p_category = 'business_context' AND p_memory_key IN (
      'business_industry', 'business_goal', 'primary_market'
    ))
  ) THEN
    RAISE EXCEPTION 'Memory field is not allowlisted.' USING ERRCODE = '22023';
  END IF;

  IF p_category = 'response_preference' AND NOT (
    (p_memory_key = 'communication_style' AND v_value IN ('concise','detailed','formal','conversational','practical'))
    OR (p_memory_key = 'preferred_format' AND v_value IN ('plain_text','bullets','steps','tables','narrative'))
    OR (p_memory_key = 'response_length' AND v_value IN ('brief','balanced','detailed'))
    OR (p_memory_key = 'preferred_language' AND v_value IN (
      'English','isiZulu','isiXhosa','Sesotho','Setswana','Afrikaans',
      'Sepedi','itsonga','Tshivenda','siSwati','isiNdebele'
    ))
    OR (p_memory_key = 'preferred_currency' AND v_value = 'ZAR')
    OR (p_memory_key = 'business_stage' AND v_value IN (
      'idea','pre_launch','operating','growing','established'
    ))
  ) THEN
    RAISE EXCEPTION 'Memory preference value is not allowlisted.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_policy
  FROM innerme_memory_private.release_policy
  WHERE singleton IS TRUE;

  IF NOT FOUND
     OR v_policy.approved IS NOT TRUE
     OR v_policy.notice_version IS NULL
     OR v_policy.retention_days NOT BETWEEN 1 AND 365
     OR v_policy.policy_version <> '2026-12-v1'
  THEN
    RAISE EXCEPTION 'InnerMe memory policy has not been approved for release.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily'
  ) THEN
    RAISE EXCEPTION 'Automated InnerMe memory expiry cleanup is unavailable.'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_consent
  FROM innerme_memory_private.consents
  WHERE user_id = p_user_id
    AND status = 'granted'
    AND purpose = 'persistent_innerme_memory'
    AND policy_version = v_policy.policy_version
    AND notice_version = v_policy.notice_version
    AND expires_at > pg_catalog.now()
  ORDER BY granted_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Current, unexpired InnerMe memory consent is required.'
      USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_existing_count
  FROM innerme_memory_private.entries
  WHERE user_id = p_user_id
    AND expires_at > pg_catalog.now();

  IF v_existing_count >= 40 AND NOT EXISTS (
    SELECT 1
    FROM innerme_memory_private.entries
    WHERE user_id = p_user_id
      AND category = p_category
      AND memory_key = p_memory_key
  ) THEN
    RAISE EXCEPTION 'The per-user InnerMe memory entry limit has been reached.'
      USING ERRCODE = '54000';
  END IF;

  INSERT INTO innerme_memory_private.entries (
    user_id, consent_id, category, memory_key, memory_value, source_surface, expires_at
  )
  VALUES (
    p_user_id, v_consent.id, p_category, p_memory_key, v_value, p_source_surface, v_consent.expires_at
  )
  ON CONFLICT (user_id, category, memory_key)
  DO UPDATE SET
    consent_id = EXCLUDED.consent_id,
    memory_value = EXCLUDED.memory_value,
    source_surface = EXCLUDED.source_surface,
    expires_at = EXCLUDED.expires_at
  RETURNING id INTO v_entry_id;

  RETURN pg_catalog.jsonb_build_object(
    'entry_id', v_entry_id,
    'category', p_category,
    'key', p_memory_key,
    'stored', true,
    'expires_at', v_consent.expires_at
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
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    e.id,
    e.category,
    e.memory_key,
    e.memory_value,
    e.source_surface,
    e.created_at,
    e.expires_at
  FROM innerme_memory_private.entries AS e
  JOIN innerme_memory_private.consents AS c
    ON c.id = e.consent_id
   AND c.user_id = e.user_id
  JOIN innerme_memory_private.release_policy AS p
    ON p.singleton IS TRUE
  WHERE e.user_id = p_user_id
    AND p.approved IS TRUE
    AND p.notice_version = c.notice_version
    AND p.policy_version = c.policy_version
    AND c.purpose = 'persistent_innerme_memory'
    AND c.status = 'granted'
    AND c.expires_at > pg_catalog.now()
    AND e.expires_at > pg_catalog.now()
    AND EXISTS (
      SELECT 1 FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily'
    )
  ORDER BY e.created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.innerme_memory_revoke_and_delete(
  p_user_id uuid,
  p_explicit_user_confirmation boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_revoked_count integer := 0;
  v_deleted_count integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A validated user ID is required.' USING ERRCODE = '22023';
  END IF;
  IF p_explicit_user_confirmation IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Explicit user confirmation is required.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  UPDATE innerme_memory_private.consents
  SET status = 'revoked',
      revoked_at = v_now
  WHERE user_id = p_user_id
    AND status = 'granted';
  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  DELETE FROM innerme_memory_private.entries
  WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'revoked_consents', v_revoked_count,
    'deleted_entries', v_deleted_count,
    'revoked_at', v_now
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.innerme_memory_get_state(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_grant_consent(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_upsert_entry(uuid, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_read_entries(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.innerme_memory_revoke_and_delete(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.innerme_memory_get_state(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_grant_consent(uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_upsert_entry(uuid, text, text, text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_read_entries(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.innerme_memory_revoke_and_delete(uuid, boolean) TO service_role;

COMMENT ON SCHEMA innerme_memory_private IS
  'Private InnerMe user-memory data. Not exposed through the Supabase Data API.';
COMMENT ON TABLE innerme_memory_private.release_policy IS
  'Management-controlled release gate. Starts unapproved with no notice version and no retention duration.';
COMMENT ON TABLE innerme_memory_private.consents IS
  'Purpose-specific InnerMe memory consent history. User deletion cascades consent records.';
COMMENT ON TABLE innerme_memory_private.entries IS
  'Structured, allowlisted user-confirmed memory only. No transcripts, prompts, or model completions.';
