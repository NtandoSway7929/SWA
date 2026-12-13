#!/usr/bin/env bash
set -euo pipefail

: "${DB_URL:?DB_URL must point to the disposable Supabase database}"

ADMIN_OWNER="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
ADMIN_TEAM="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
ASSESSMENT_ID="abababab-abab-4bab-8bab-abababababab"
REQUEST_VERIFY_FIRST="cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcd01"
REQUEST_COMPLETE_FIRST="cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcd02"
REQUEST_REJECT_FIRST="cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcd03"

VERIFY_OUT="$(mktemp)"
PROGRESS_OUT="$(mktemp)"
TERMINAL_FIRST_OUT="$(mktemp)"
TERMINAL_SECOND_OUT="$(mktemp)"
REJECT_FIRST_OUT="$(mktemp)"
COMPLETE_SECOND_OUT="$(mktemp)"
PIDS=()

cleanup() {
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  rm -f "$VERIFY_OUT" "$PROGRESS_OUT" "$TERMINAL_FIRST_OUT" "$TERMINAL_SECOND_OUT" "$REJECT_FIRST_OUT" "$COMPLETE_SECOND_OUT"
}
trap cleanup EXIT

wait_for_lock_wait() {
  local application_name="$1"
  local waiting=0

  for attempt in $(seq 1 100); do
    waiting="$(psql "$DB_URL" -X -q -Atc "select count(*) from pg_stat_activity where application_name='$application_name' and wait_event_type='Lock';")"
    if [ "$waiting" -gt 0 ]; then
      return 0
    fi
    sleep 0.1
  done

  return 1
}

psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
(
    '$ADMIN_OWNER', 'authenticated', 'authenticated',
    'bof-privacy-concurrency-owner@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
),
(
    '$ADMIN_TEAM', 'authenticated', 'authenticated',
    'bof-privacy-concurrency-team@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

insert into public.admin_users (user_id, full_name, email, role, active)
values (
    '$ADMIN_TEAM', 'BOF Privacy Concurrency QA Team Member',
    'bof-privacy-concurrency-team@example.test', 'team_member', true
)
on conflict (user_id) do update
set role='team_member', active=true;

insert into public.business_assessments (id, business_profile)
values (
    '$ASSESSMENT_ID',
    jsonb_build_object('business_name', 'Synthetic privacy concurrency assessment')
)
on conflict (id) do nothing;

insert into public.business_assessment_privacy_requests (
    id, assessment_id, request_type, request_channel, identity_verified,
    verified_at, verification_method, status, case_reference, request_summary,
    recorded_by, assigned_to
)
values
(
    '$REQUEST_VERIFY_FIRST', '$ASSESSMENT_ID', 'access', 'email', false,
    null, null, 'verification_pending', 'PRIVACY-CONCURRENCY-VERIFY',
    'Synthetic request for verification and processing race QA.',
    '$ADMIN_OWNER', '$ADMIN_OWNER'
),
(
    '$REQUEST_COMPLETE_FIRST', '$ASSESSMENT_ID', 'access', 'email', true,
    now(), 'reply_to_assessment_email', 'in_progress', 'PRIVACY-CONCURRENCY-COMPLETE',
    'Synthetic verified request for completion race QA.',
    '$ADMIN_OWNER', '$ADMIN_OWNER'
),
(
    '$REQUEST_REJECT_FIRST', '$ASSESSMENT_ID', 'access', 'email', true,
    now(), 'reply_to_assessment_email', 'in_progress', 'PRIVACY-CONCURRENCY-REJECT',
    'Synthetic verified request for rejection race QA.',
    '$ADMIN_OWNER', '$ADMIN_OWNER'
);
SQL

# Ordering 1: verification locks and updates the request first. The team-admin
# status update must wait; after verification commits it should observe "verified"
# and successfully move the request to in_progress.
PGAPPNAME=bof-privacy-verify-first psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$VERIFY_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_OWNER', true);
set local role authenticated;
select public.verify_business_assessment_privacy_request(
    '$REQUEST_VERIFY_FIRST',
    'reply_to_assessment_email',
    'Synthetic verified contact-channel evidence for the concurrency test.'
);
select pg_sleep(8);
commit;
SQL
VERIFY_PID=$!
PIDS+=("$VERIFY_PID")

sleep 1
PGAPPNAME=bof-privacy-progress-waits psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$PROGRESS_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_TEAM', true);
set local role authenticated;
select public.update_business_assessment_privacy_request_status(
    '$REQUEST_VERIFY_FIRST',
    'in_progress',
    'Synthetic team administrator begins the verified privacy request.'
);
commit;
SQL
PROGRESS_PID=$!
PIDS+=("$PROGRESS_PID")

if ! wait_for_lock_wait "bof-privacy-progress-waits"; then
  echo "The in_progress session did not wait for the verification transaction's request-row lock." >&2
  exit 1
fi

wait "$VERIFY_PID"
wait "$PROGRESS_PID"
PIDS=()

verification_state="$(psql "$DB_URL" -X -q -Atc "select status || ':' || identity_verified::text from public.business_assessment_privacy_requests where id='$REQUEST_VERIFY_FIRST';")"
test "$verification_state" = "in_progress:true"

verification_events="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_privacy_request_events where request_id='$REQUEST_VERIFY_FIRST' and ((event_type='identity_verified' and previous_status='verification_pending' and new_status='verified') or (event_type='status_changed' and previous_status='verified' and new_status='in_progress'));")"
test "$verification_events" = "2"

# Ordering 2: completion locks the request first. A competing rejection waits;
# after completion commits, the rejection must fail because completed is terminal.
PGAPPNAME=bof-privacy-complete-first psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$TERMINAL_FIRST_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_OWNER', true);
set local role authenticated;
select public.update_business_assessment_privacy_request_status(
    '$REQUEST_COMPLETE_FIRST',
    'completed',
    'Synthetic verified request completion wins the terminal-state race.'
);
select pg_sleep(8);
commit;
SQL
COMPLETE_PID=$!
PIDS+=("$COMPLETE_PID")

sleep 1
PGAPPNAME=bof-privacy-reject-waits psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$TERMINAL_SECOND_OUT" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_TEAM', true);
set local role authenticated;
select public.update_business_assessment_privacy_request_status(
    '$REQUEST_COMPLETE_FIRST',
    'rejected',
    'Synthetic competing rejection must not overwrite completion.'
);
commit;
SQL
REJECT_PID=$!
PIDS+=("$REJECT_PID")

if ! wait_for_lock_wait "bof-privacy-reject-waits"; then
  echo "The rejection session did not wait for the completion transaction's request-row lock." >&2
  exit 1
fi

wait "$COMPLETE_PID"
set +e
wait "$REJECT_PID"
reject_status=$?
set -e
PIDS=()
if [ "$reject_status" -eq 0 ]; then
  echo "A rejection unexpectedly overwrote a completed privacy request." >&2
  exit 1
fi
grep -q "Completed or rejected requests cannot be changed" "$TERMINAL_SECOND_OUT"

completion_state="$(psql "$DB_URL" -X -q -Atc "select status || ':' || (completed_at is not null)::text from public.business_assessment_privacy_requests where id='$REQUEST_COMPLETE_FIRST';")"
test "$completion_state" = "completed:true"
completion_events="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_privacy_request_events where request_id='$REQUEST_COMPLETE_FIRST' and event_type='status_changed' and new_status='completed';")"
test "$completion_events" = "1"

# Ordering 3: rejection locks the request first. A competing completion waits;
# after rejection commits, completion must fail because rejected is terminal.
PGAPPNAME=bof-privacy-reject-first psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$REJECT_FIRST_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_OWNER', true);
set local role authenticated;
select public.update_business_assessment_privacy_request_status(
    '$REQUEST_REJECT_FIRST',
    'rejected',
    'Synthetic verified request rejection wins the terminal-state race.'
);
select pg_sleep(8);
commit;
SQL
REJECT_FIRST_PID=$!
PIDS+=("$REJECT_FIRST_PID")

sleep 1
PGAPPNAME=bof-privacy-complete-waits psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$COMPLETE_SECOND_OUT" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_TEAM', true);
set local role authenticated;
select public.update_business_assessment_privacy_request_status(
    '$REQUEST_REJECT_FIRST',
    'completed',
    'Synthetic competing completion must not overwrite rejection.'
);
commit;
SQL
COMPLETE_SECOND_PID=$!
PIDS+=("$COMPLETE_SECOND_PID")

if ! wait_for_lock_wait "bof-privacy-complete-waits"; then
  echo "The completion session did not wait for the rejection transaction's request-row lock." >&2
  exit 1
fi

wait "$REJECT_FIRST_PID"
set +e
wait "$COMPLETE_SECOND_PID"
complete_status=$?
set -e
PIDS=()
if [ "$complete_status" -eq 0 ]; then
  echo "A completion unexpectedly overwrote a rejected privacy request." >&2
  exit 1
fi
grep -q "Completed or rejected requests cannot be changed" "$COMPLETE_SECOND_OUT"

rejection_state="$(psql "$DB_URL" -X -q -Atc "select status || ':' || (completed_at is null)::text from public.business_assessment_privacy_requests where id='$REQUEST_REJECT_FIRST';")"
test "$rejection_state" = "rejected:true"
rejection_events="$(psql "$DB_URL" -X -q -Atc "select count(*) from public.business_assessment_privacy_request_events where request_id='$REQUEST_REJECT_FIRST' and event_type='status_changed' and new_status='rejected';")"
test "$rejection_events" = "1"

echo "BOF privacy-request concurrency test passed: verification preceded processing; completion and rejection each won their row lock in separate races; waiting terminal updates were rejected with no contradictory audit events."
