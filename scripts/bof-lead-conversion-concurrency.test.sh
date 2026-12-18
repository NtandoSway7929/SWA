#!/usr/bin/env bash
set -euo pipefail

: "${DB_URL:?DB_URL must point to the disposable Supabase database}"

ASSESSMENT_A="cccccccc-cccc-4ccc-8ccc-ccccccccccc9"
ASSESSMENT_B="cccccccc-cccc-4ccc-8ccc-cccccccccc10"
ENQUIRY_A="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee9"
ENQUIRY_B="eeeeeeee-eeee-4eee-8eee-eeeeeeeeee10"
ADMIN_A="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
ADMIN_B="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
EMAIL="concurrency-shared@example.test"
PHONE="0829999999"
BUSINESS="Concurrent Shared Co"
A_OUT="$(mktemp)"
B_OUT="$(mktemp)"
cleanup() {
  rm -f "$A_OUT" "$B_OUT"
}
trap cleanup EXIT

psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
insert into public.business_assessments (
 id, assessment_version, status, business_name, industry, business_profile,
 responses, findings, report, contact_requested, submission_key, lead_id
) values
 ('$ASSESSMENT_A', 'bof-test-v1', 'contact_requested', '$BUSINESS', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd9', null),
 ('$ASSESSMENT_B', 'bof-test-v1', 'contact_requested', '$BUSINESS', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-dddddddddd10', null);
insert into public.website_enquiries (id, assessment_id, name, email, phone, business_name, status, converted_lead_id)
values
 ('$ENQUIRY_A', '$ASSESSMENT_A', 'Concurrent Contact A', '$EMAIL', '$PHONE', '$BUSINESS', 'new', null),
 ('$ENQUIRY_B', '$ASSESSMENT_B', 'Concurrent Contact B', '$EMAIL', '$PHONE', '$BUSINESS', 'new', null);
SQL

preview_a="$(PGAPPNAME=bof-concurrency-preview-a psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "begin;
select set_config('request.jwt.claim.sub', '$ADMIN_A', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', '$ADMIN_A', 'aal', 'aal2')::text, true);
select public.convert_business_assessment_to_lead('$ASSESSMENT_A', 'preview')->>'status';
commit;" | grep -E '^(ready_to_create|review_required)$' | tail -n 1)"
preview_b="$(PGAPPNAME=bof-concurrency-preview-b psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "begin;
select set_config('request.jwt.claim.sub', '$ADMIN_B', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', '$ADMIN_B', 'aal', 'aal2')::text, true);
select public.convert_business_assessment_to_lead('$ASSESSMENT_B', 'preview')->>'status';
commit;" | grep -E '^(ready_to_create|review_required)$' | tail -n 1)"
test "$preview_a" = "ready_to_create"
test "$preview_b" = "ready_to_create"

PGAPPNAME=bof-concurrency-a psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At >"$A_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_A', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', '$ADMIN_A', 'aal', 'aal2')::text, true);
select public.convert_business_assessment_to_lead('$ASSESSMENT_A', 'create_new', null, null, true, array[]::uuid[])->>'status';
select pg_sleep(15);
commit;
SQL
A_PID=$!

sleep 1
PGPGAPPNAME=bof-concurrency-b psql "$DB_URL" -X -v ON_ERROR_STOP=1 -At >"$B_OUT" <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN_B', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', '$ADMIN_B', 'aal', 'aal2')::text, true);
select public.convert_business_assessment_to_lead('$ASSESSMENT_B', 'create_new', null, null, true, array[]::uuid[])->>'status';
commit;
SQL_PID=$!

# Do not accept a merely sequential run: prove session B is waiting on A's advisory lock.
waiting=0
for attempt in $(seq 1 60); do
  waiting="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from pg_stat_activity where application_name='bof-concurrency-b' and wait_event_type='Lock' and wait_event='advisory';")"
  if [ "$waiting" -gt 0 ]; then
    break
  fi
  sleep 0.2
done
if [ "$waiting" -eq 0 ]; then
  kill "$A_PID" "$B_PID" 2>/dev/null || true
  wait "$A_PID" 2>/dev/null || true
  wait "$B_PID" 2>/dev/null || true
  echo "Session B never waited on the shared advisory lock." >&2
  exit 1
fi

wait "$A_PID"
wait "$B_PID"

grep -qx "created" "$A_OUT"
grep -qx "review_required" "$B_OUT"

lead_count="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from public.leads where email='$EMAIL';")"
linked_count="$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atc "select count(*) from public.business_assessments where id in ('$ASSESSMENT_A','$ASSESSMENT_B') and lead_id is not null;")"
test "$lead_count" = "1"
test "$linked_count" = "1"

echo "BOF two-session concurrency test passed: A created one lead; B waited, then received review_required; only one assessment was linked."
