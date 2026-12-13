#!/usr/bin/env bash
set -euo pipefail

: "${DB_URL:?DB_URL must point to the disposable Supabase database}"

ADMIN_ID="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
ASSESSMENT_HOLD_FIRST="11111111-1111-4111-8111-111111111111"
ASSESSMENT_PURGE_FIRST="33333333-3333-4333-8333-333333333333"
EVIDENCE_HOLD_FIRST="22222222-2222-4222-8222-222222222222"
EVIDENCE_PURGE_FIRST="44444444-4444-4444-8444-444444444444"

HOLD_OUT="$(mktemp)"
PURGE_OUT="$(mktemp)"
HOLD_AFTER_PURGE_OUT="$(mktemp)"
cleanup() {
  rm -f "$HOLD_OUT" "$PURGE_OUT" "$HOLD_AFTER_PURGE_OUT"
}
trap cleanup EXIT

create_expired_evidence() {
  local assessment_id="$1"
  local evidence_id="$2"
  local url="$3"

  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
alter table public.business_assessment_manual_evidence
    disable trigger business_assessment_manual_evidence_stamp_created_at;

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    consent_version, captured_by, created_at, expires_at
) values (
    '$evidence_id', '$assessment_id',
    'website', 'website', 'observed', '$url',
    'bof-public-presence-manual-v2', '$ADMIN_ID',
    now() - interval '100 days', now() - interval '10 days'
);

alter table public.business_assessment_manual_evidence
    enable trigger business_assessment_manual_evidence_stamp_created_at;
SQL
}

wait_for_pg_sleep() {
  local application_name="$1"
  local waiting=0
  for attempt in $(seq 1 60); do
    waiting="$(psql "$DB_URL" -X -q -Atc "select count(*) from pg_stat_activity where application_name='$application_name' and wait_event_type='Timeout' and wait_event='PgSleep';")"
    if [ "$waiting" -gt 0 ]; then
      return 0
    fi
    sleep 0.2
  done
  return 1
}

psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
    '$ADMIN_ID', 'authenticated', 'authenticated',
    'bof-retention-concurrency@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values (
    '$ASSESSMENT_HOLD_FIRST',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
);
SQL

create_expired_evidence "$ASSESSMENT_HOLD_FIRST" "$EVIDENCE_HOLD_FIRST" "https://retention-hold-first.example.com/"

expired_before_hold="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_manual_evidence where id='$EVIDENCE_HOLD_FIRST' and expires_at <= now();")"
test "$expired_before_hold" = "1"

# Ordering 1: the hold RPC locks the expired evidence row first. The purge's
# FOR UPDATE SKIP LOCKED must skip that row instead of deleting or waiting on it.
PGAPPNAME=bof-retention-hold-first psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$HOLD_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
set local role authenticated;
select public.set_business_assessment_manual_evidence_retention_hold(
    '$EVIDENCE_HOLD_FIRST',
    clock_timestamp() + interval '30 days',
    'Synthetic hold-first retention concurrency test reason.'
);
select pg_sleep(8);
commit;
SQL
HOLD_PID=$!

if ! wait_for_pg_sleep "bof-retention-hold-first"; then
  kill "$HOLD_PID" 2>/dev/null || true
  wait "$HOLD_PID" 2>/dev/null || true
  echo "The hold transaction did not retain its evidence-row lock during the test window." >&2
  exit 1
fi

PGAPPNAME=bof-retention-purge-skips psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$PURGE_OUT" <<SQL
begin;
set local role service_role;
select public.purge_expired_business_assessment_manual_evidence(1000);
commit;
SQL

grep -qx "0" "$PURGE_OUT"
hold_lock_still_open="$(psql "$DB_URL" -X -q -Atc "select count(*) from pg_stat_activity where application_name='bof-retention-hold-first' and wait_event_type='Timeout' and wait_event='PgSleep';")"
test "$hold_lock_still_open" = "1"
wait "$HOLD_PID"

held_count="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_manual_evidence where id='$EVIDENCE_HOLD_FIRST' and expires_at <= now() and retention_hold_until > now();")"
hold_event_count="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_manual_evidence_retention_events where evidence_id='$EVIDENCE_HOLD_FIRST' and action='hold_set';")"
test "$held_count" = "1"
test "$hold_event_count" = "1"

# Add a second expired row only after the first scenario. This ensures the
# global batch purge has exactly one eligible row in the purge-first ordering.
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
insert into public.business_assessments (id, business_profile)
values (
    '$ASSESSMENT_PURGE_FIRST',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
);
SQL
create_expired_evidence "$ASSESSMENT_PURGE_FIRST" "$EVIDENCE_PURGE_FIRST" "https://retention-purge-first.example.com/"

# Ordering 2: purge locks and deletes the expired row inside an uncommitted
# transaction. A concurrent hold waits; after purge commits, the hold must fail
# with P0002 because the evidence no longer exists.
PGAPPNAME=bof-retention-purge-first psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$PURGE_OUT" <<SQL &
begin;
set local role service_role;
select public.purge_expired_business_assessment_manual_evidence(1000);
select pg_sleep(8);
commit;
SQL
PURGE_PID=$!

if ! wait_for_pg_sleep "bof-retention-purge-first"; then
  kill "$PURGE_PID" 2>/dev/null || true
  wait "$PURGE_PID" 2>/dev/null || true
  echo "The purge transaction did not retain its evidence-row lock during the test window." >&2
  exit 1
fi

PGAPPNAME=bof-retention-hold-waits psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$HOLD_AFTER_PURGE_OUT" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
set local role authenticated;
select public.set_business_assessment_manual_evidence_retention_hold(
    '$EVIDENCE_PURGE_FIRST',
    clock_timestamp() + interval '30 days',
    'Synthetic purge-first retention concurrency test reason.'
);
commit;
SQL
HOLD_AFTER_PURGE_PID=$!

waiting=0
for attempt in $(seq 1 60); do
  waiting="$(psql "$DB_URL" -X -q -Atc "select count(*) from pg_stat_activity where application_name='bof-retention-hold-waits' and wait_event_type='Lock';")"
  if [ "$waiting" -gt 0 ]; then
    break
  fi
  sleep 0.2
done

if [ "$waiting" -eq 0 ]; then
  kill "$PURGE_PID" "$HOLD_AFTER_PURGE_PID" 2>/dev/null || true
  wait "$PURGE_PID" 2>/dev/null || true
  wait "$HOLD_AFTER_PURGE_PID" 2>/dev/null || true
  echo "The hold session did not wait on the purge transaction's evidence-row lock." >&2
  exit 1
fi

wait "$PURGE_PID"
grep -qx "1" "$PURGE_OUT"

set +e
wait "$HOLD_AFTER_PURGE_PID"
hold_after_purge_status=$?
set -e
if [ "$hold_after_purge_status" -eq 0 ]; then
  echo "A retention hold unexpectedly succeeded after the evidence row was purged." >&2
  exit 1
fi
grep -q "Manual evidence record not found" "$HOLD_AFTER_PURGE_OUT"

purged_count="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_manual_evidence where id='$EVIDENCE_PURGE_FIRST';")"
purged_hold_events="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_manual_evidence_retention_events where evidence_id='$EVIDENCE_PURGE_FIRST' and action='hold_set';")"
test "$purged_count" = "0"
test "$purged_hold_events" = "0"

echo "BOF retention-hold/purge concurrency test passed: hold-first preserved the evidence; purge-first deleted it and the waiting hold failed with P0002."
