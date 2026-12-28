CREATE OR REPLACE FUNCTION public.innerme_memory_upsert_entry(p_user_id uuid, p_category text, p_memory_key text, p_memory_value text, p_source_surface text, p_explicit_user_confirmation boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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

  -- Serialize saves against revoke/delete and consent-grant operations for this user.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );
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
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Current, unexpired InnerMe memory consent is required.'
      USING ERRCODE = '55000';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_existing_count
  FROM innerme_memory_private.entries
  WHERE user_id = p_user_id
    AND consent_id = v_consent.id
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
$function$
;

CREATE OR REPLACE FUNCTION public.innerme_memory_get_state(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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

  -- Do not disclose even a count for stored entries while the current release
  -- policy or the user's consent is inactive/expired.
  SELECT pg_catalog.count(*)::integer INTO v_entry_count
  FROM innerme_memory_private.entries AS e
  JOIN innerme_memory_private.consents AS c
    ON c.id = e.consent_id
   AND c.user_id = e.user_id
  WHERE e.user_id = p_user_id
    AND v_policy.approved IS TRUE
    AND v_policy.notice_version = c.notice_version
    AND v_policy.policy_version = c.policy_version
    AND c.purpose = 'persistent_innerme_memory'
    AND c.status = 'granted'
    AND c.expires_at > pg_catalog.now()
    AND e.expires_at > pg_catalog.now();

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
$function$
;
