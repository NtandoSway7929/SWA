BEGIN;
SET LOCAL search_path = extensions, public, pg_catalog;
SELECT no_plan();

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at
) VALUES
  ('81111111-1111-4111-8111-111111111111','authenticated','authenticated','memory-a@invalid.example','',now(),now(),now()),
  ('82222222-2222-4222-8222-222222222222','authenticated','authenticated','memory-b@invalid.example','',now(),now(),now()),
  ('83333333-3333-4333-8333-333333333333','authenticated','authenticated','memory-c@invalid.example','',now(),now(),now())
ON CONFLICT (id) DO NOTHING;

SELECT ok(
  (SELECT approved IS FALSE AND notice_version IS NULL AND retention_days IS NULL
   FROM innerme_memory_private.release_policy WHERE singleton),
  'Persistent memory release policy starts disabled with no notice or retention period.'
);

SELECT ok(
  (SELECT count(*) = 1 FROM cron.job WHERE jobname = 'innerme-memory-expiry-daily' AND active AND schedule = '*/15 * * * *'),
  'A 15-minute expiry-cleanup job is installed.'
);

SELECT ok(
  (SELECT bool_and(c.relrowsecurity)
   FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'innerme_memory_private' AND c.relkind = 'r'),
  'All private memory tables have row-level security enabled.'
);

SELECT ok(
  NOT pg_catalog.has_table_privilege('anon','innerme_memory_private.entries','SELECT')
  AND NOT pg_catalog.has_table_privilege('authenticated','innerme_memory_private.entries','SELECT')
  AND NOT pg_catalog.has_table_privilege('service_role','innerme_memory_private.entries','SELECT'),
  'No API role can read the private memory table directly.'
);

SELECT ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(
      'public.innerme_memory_upsert_entry(uuid,text,text,text,text,boolean)'::regprocedure
    ),
    'pg_advisory_xact_lock'
  ) > 0
  AND pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(
      'public.innerme_memory_upsert_entry(uuid,text,text,text,text,boolean)'::regprocedure
    ),
    'FOR UPDATE'
  ) > 0,
  'Memory saves serialize with consent revocation and lock the active consent row.'
);

SELECT ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(
      'public.innerme_memory_get_state(uuid)'::regprocedure
    ),
    'v_policy.approved IS TRUE'
  ) > 0
  AND pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(
      'public.innerme_memory_get_state(uuid)'::regprocedure
    ),
    'c.status = ''granted'''
  ) > 0,
  'Memory state counts require the currently approved policy and active consent.'
);

SELECT ok(
  NOT pg_catalog.has_function_privilege('anon','public.innerme_memory_get_state(uuid)','EXECUTE')
  AND NOT pg_catalog.has_function_privilege('authenticated','public.innerme_memory_get_state(uuid)','EXECUTE')
  AND pg_catalog.has_function_privilege('service_role','public.innerme_memory_get_state(uuid)','EXECUTE'),
  'Only service_role can execute the private memory gateway RPC.'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'innerme_memory_private.entries'::regclass
      AND conname = 'innerme_memory_business_context_value_allowlist_check'
      AND contype = 'c'
  ),
  'Business-context memory has a database-level finite-value constraint.'
);

SELECT throws_ok(
  $$SELECT public.innerme_memory_grant_consent('81111111-1111-4111-8111-111111111111', true)$$,
  '55000',
  'InnerMe memory policy has not been approved for release.',
  'Consent cannot be granted until the published notice and retention policy are approved.'
);

UPDATE innerme_memory_private.release_policy
SET approved = true,
    notice_version = 'innerme-memory-test-v1',
    retention_days = 30,
    approved_at = now(),
    approved_by = '81111111-1111-4111-8111-111111111111'
WHERE singleton IS TRUE;

SET LOCAL ROLE service_role;

DO $service_role_memory_scenarios$
DECLARE
  v_grant jsonb;
  v_write jsonb;
  v_revoke jsonb;
  v_count integer;
  v_rejected boolean := false;
BEGIN
  v_grant := public.innerme_memory_grant_consent(
    '81111111-1111-4111-8111-111111111111', true
  );
  IF v_grant->>'status' <> 'granted' THEN
    RAISE EXCEPTION 'Consent grant did not return granted status.';
  END IF;

  v_write := public.innerme_memory_upsert_entry(
    '81111111-1111-4111-8111-111111111111',
    'response_preference','communication_style','concise','insights',true
  );
  IF v_write->>'stored' <> 'true' THEN
    RAISE EXCEPTION 'Memory write did not report success.';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_count
  FROM public.innerme_memory_read_entries('81111111-1111-4111-8111-111111111111');
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected one memory entry before revocation; found %.', v_count;
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_count
  FROM public.innerme_memory_read_entries('82222222-2222-4222-8222-222222222222');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'A different user can read this memory entry.';
  END IF;

  BEGIN
    PERFORM public.innerme_memory_upsert_entry(
      '81111111-1111-4111-8111-111111111111',
      'business_context','business_goal','owner@example.com','insights',true
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'An email address was accepted as a memory value.';
  END IF;

  v_revoke := public.innerme_memory_revoke_and_delete(
    '81111111-1111-4111-8111-111111111111', true
  );
  IF (v_revoke->>'deleted_entries')::integer <> 1 THEN
    RAISE EXCEPTION 'Revocation did not atomically delete the stored entry.';
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_count
  FROM public.innerme_memory_read_entries('81111111-1111-4111-8111-111111111111');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Memory remained readable after revocation.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.innerme_memory_upsert_entry(
      '81111111-1111-4111-8111-111111111111',
      'response_preference','communication_style','concise','insights',true
    );
  EXCEPTION WHEN SQLSTATE '55000' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'A memory write was accepted after consent revocation.';
  END IF;

  PERFORM public.innerme_memory_grant_consent(
    '82222222-2222-4222-8222-222222222222', true
  );
  PERFORM public.innerme_memory_upsert_entry(
    '82222222-2222-4222-8222-222222222222',
    'business_context','business_industry','creative_media','website',true
  );

  v_rejected := false;
  BEGIN
    PERFORM public.innerme_memory_upsert_entry(
      '82222222-2222-4222-8222-222222222222',
      'business_context','business_goal','I need more customers for my family business','website',true
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Free-form business context was accepted instead of a controlled option.';
  END IF;

  PERFORM public.innerme_memory_grant_consent(
    '83333333-3333-4333-8333-333333333333', true
  );
  PERFORM public.innerme_memory_upsert_entry(
    '83333333-3333-4333-8333-333333333333',
    'business_context','primary_market','south_africa','website',true
  );
END;
$service_role_memory_scenarios$;

RESET ROLE;

SELECT pass('Service-role consent, memory isolation, PII rejection and revoke/delete scenarios passed.');

UPDATE innerme_memory_private.consents
SET granted_at = now() - interval '31 days',
    expires_at = now() - interval '1 minute'
WHERE user_id = '82222222-2222-4222-8222-222222222222'
  AND status = 'granted';

UPDATE innerme_memory_private.entries
SET expires_at = now() - interval '1 minute'
WHERE user_id = '82222222-2222-4222-8222-222222222222';

SELECT lives_ok(
  $$SELECT innerme_memory_private.expire_due_entries()$$,
  'The expiry cleanup function executes.'
);

SELECT is(
  (SELECT status FROM innerme_memory_private.consents
   WHERE user_id = '82222222-2222-4222-8222-222222222222'),
  'expired',
  'Expired consent is transitioned to expired status.'
);

SELECT is(
  (SELECT count(*)::integer FROM innerme_memory_private.entries
   WHERE user_id = '82222222-2222-4222-8222-222222222222'),
  0,
  'Expired memory entries are removed.'
);

DELETE FROM auth.users
WHERE id = '83333333-3333-4333-8333-333333333333';

SELECT is(
  (SELECT count(*)::integer FROM innerme_memory_private.consents
   WHERE user_id = '83333333-3333-4333-8333-333333333333'),
  0,
  'Account deletion cascades to consent records.'
);

SELECT is(
  (SELECT count(*)::integer FROM innerme_memory_private.entries
   WHERE user_id = '83333333-3333-4333-8333-333333333333'),
  0,
  'Account deletion cascades to memory entries.'
);

SELECT * FROM finish();
ROLLBACK;
