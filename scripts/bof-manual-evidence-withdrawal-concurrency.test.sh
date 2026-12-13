#!/usr/bin/env bash
set -euo pipefail

: "${DB_URL:?DB_URL must point to the disposable Supabase database}"

ADMIN_ID="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
ASSESSMENT_EVIDENCE_FIRST="dddddddd-dddd-4ddd-8ddd-ddddddddddd1"
ASSESSMENT_WITHDRAWAL_FIRST="dddddddd-dddd-4ddd-8ddd-ddddddddddd2"
EVIDENCE_ID="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1"
EVIDENCE_AFTER_WITHDRAWAL_ID="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2"
EVIDENCE_OUT="$(mktemp)"
WITHDRAWAL_OUT="$(mktemp)"
cleanup() {
  rm -f "$EVIDENCE_OUT" "$WITHDRAWAL_OUT"
}
trap cleanup EXIT

psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
    '$ADMIN_ID', 'authenticated', 'authenticated',
    'bof-evidence-concurrency@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values
(
    '$ASSESSMENT_EVIDENCE_FIRST',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
),
(
    '$ASSESSMENT_WITHDRAWAL_FIRST',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
);
SQL

# Ordering 1: evidence obtains the parent lock first. Withdrawal must wait; after
# the evidence transaction commits, withdrawal is allowed and recorded second.
PGAPPNAME=bof-evidence-first psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At >"$EVIDENCE_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
set local role authenticated;
insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    source_title, consent_version, captured_by
) values (
    '$EVIDENCE_ID', '$ASSESSMENT_EVIDENCE_FIRST',
    'website', 'website', 'observed', 'https://evidence-first.example.test/',
    'Evidence-first concurrency fixture', 'bof-public-presence-manual-v2',
    '$ADMIN_ID'
);
select pg_sleep(8);
commit;
SQL
EVIDENCE_PID=$!

sleep 1
PGAPPNAME=bof-withdrawal-waits psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At >"$WITHDRAWAL_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
set local role authenticated;
insert into public.business_assessment_manual_evidence_withdrawals (
    assessment_id, consent_version, request_channel, verification_method,
    request_reference, identity_verified, recorded_by
) values (
    '$ASSESSMENT_EVIDENCE_FIRST', 'bof-public-presence-manual-v2',
    'email', 'reply_to_assessment_email', 'concurrency-evidence-first',
    true, '$ADMIN_ID'
);
commit;
SQL
WITHDRAWAL_PID=$!

waiting=0
for attempt in $(seq 1 60); do
  waiting="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from pg_stat_activity where application_name='bof-withdrawal-waits' and wait_event_type='Lock';")"
  if [ "$waiting" -gt 0 ]; then break; fi
  sleep 0.2
done
if [ "$waiting" -eq 0 ]; then
  kill "$EVIDENCE_PID" "$WITHDRAWAL_PID" 2>/dev/null || true
  wait "$EVIDENCE_PID" 2>/dev/null || true
  wait "$WITHDRAWAL_PID" 2>/dev/null || true
  echo "Withdrawal session did not wait for the evidence transaction's parent-row lock." >&2
  exit 1
fi
wait "$EVIDENCE_PID"
wait "$WITHDRAWAL_PID"

evidence_first_count="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from public.business_assessment_manual_evidence where id='$EVIDENCE_ID';")"
withdrawal_first_count="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from public.business_assessment_manual_evidence_withdrawals where assessment_id='$ASSESSMENT_EVIDENCE_FIRST';")"
test "$evidence_first_count" = "1"
test "$withdrawal_first_count" = "1"

# Ordering 2: withdrawal obtains the parent lock first. Evidence must wait, then
# fail closed after the withdrawal transaction commits.
: >"$WITHDRAWAL_OUT"
PGAPPNAME=bof-withdrawal-first psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At >"$WITHDRAWAL_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
set local role authenticated;
insert into public.business_assessment_manual_evidence_withdrawals (
    assessment_id, consent_version, request_channel, verification_method,
    request_reference, identity_verified, recorded_by
) values (
    '$ASSESSMENT_WITHDRAWAL_FIRST', 'bof-public-presence-manual-v2',
    'email', 'reply_to_assessment_email', 'concurrency-withdrawal-first',
    true, '$ADMIN_ID'
);
select pg_sleep(8);
commit;
SQL
WITHDRAWAL_FIRST_PID=$!

sleep 1
: >"$EVIDENCE_OUT"
PGAPPNAME=bof-evidence-rejected psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At >"$EVIDENCE_OUT" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
set local role authenticated;
insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    source_title, consent_version, captured_by
) values (
    '$EVIDENCE_AFTER_WITHDRAWAL_ID', '$ASSESSMENT_WITHDRAWAL_FIRST',
    'website', 'website', 'observed', 'https://withdrawal-first.example.test/',
    'Withdrawal-first concurrency fixture', 'bof-public-presence-manual-v2',
    '$ADMIN_ID'
);
commit;
SQL
EVIDENCE_REJECTED_PID=$!

waiting=0
for attempt in $(seq 1 60); do
  waiting="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from pg_stat_activity where application_name='bof-evidence-rejected' and wait_event_type='Lock';")"
  if [ "$waiting" -gt 0 ]; then break; fi
  sleep 0.2
done
if [ "$waiting" -eq 0 ]; then
  kill "$WITHDRAWAL_FIRST_PID" "$EVIDENCE_REJECTED_PID" 2>/dev/null || true
  wait "$WITHDRAWAL_FIRST_PID" 2>/dev/null || true
  wait "$EVIDENCE_REJECTED_PID" 2>/dev/null || true
  echo "Evidence session did not wait for the withdrawal transaction's parent-row lock." >&2
  exit 1
fi

wait "$WITHDRAWAL_FIRST_PID"
set +e
wait "$EVIDENCE_REJECTED_PID"
evidence_status=$?
set -e
if [ "$evidence_status" -eq 0 ]; then
  echo "Evidence insert unexpectedly succeeded after a concurrent withdrawal." >&2
  exit 1
fi
grep -q "Manual evidence is blocked because consent was withdrawn" "$EVIDENCE_OUT"

rejected_evidence_count="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from public.business_assessment_manual_evidence where id='$EVIDENCE_AFTER_WITHDRAWAL_ID';")"
withdrawal_second_count="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from public.business_assessment_manual_evidence_withdrawals where assessment_id='$ASSESSMENT_WITHDRAWAL_FIRST';")"
test "$rejected_evidence_count" = "0"
test "$withdrawal_second_count" = "1"

echo "BOF evidence/withdrawal concurrency test passed: evidence-first completed before withdrawal; withdrawal-first blocked the waiting evidence insert."
