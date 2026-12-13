#!/usr/bin/env bash
set -euo pipefail

: "${DB_URL:?DB_URL must point to the disposable Supabase database}"

SCOPE="assessment_ip"
IDENTIFIER_HASH="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
MAX_ATTEMPTS=10
WINDOW_SECONDS=3600
REQUESTS=12
APP_PREFIX="bof-rate-limit-concurrency"
OUT_DIR="$(mktemp -d)"
PIDS=()

cleanup() {
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  rm -rf "$OUT_DIR"
}
trap cleanup EXIT

psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
delete from public.business_assessment_rate_limits
 where scope = '$SCOPE'
   and identifier_hash = '$IDENTIFIER_HASH';
SQL

# Launch all request sessions before any of their rate-limit calls are allowed
# to proceed. Each session waits inside the same transaction, then races on the
# same unique bucket key.
for index in $(seq 1 "$REQUESTS"); do
  output_file="$OUT_DIR/request-$index.out"
  PGAPPNAME="$APP_PREFIX-$index" psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -At >"$output_file" 2>&1 <<SQL &
begin;
set local role service_role;
select pg_sleep(5);
select allowed::text || ':' || retry_after_seconds::text
  from public.take_business_assessment_rate_limit(
      '$SCOPE', '$IDENTIFIER_HASH', $MAX_ATTEMPTS, $WINDOW_SECONDS
  );
commit;
SQL
  PIDS+=("$!")
done

# Verify that all 12 sessions are concurrently inside the deliberate wait,
# rather than accepting a merely sequential loop.
waiting=0
for attempt in $(seq 1 100); do
  waiting="$(psql "$DB_URL" -X -q -Atc "select count(*) from pg_stat_activity where application_name like '$APP_PREFIX-%' and wait_event_type='Timeout' and wait_event='PgSleep';")"
  if [ "$waiting" -eq "$REQUESTS" ]; then
    break
  fi
  sleep 0.1
done

if [ "$waiting" -ne "$REQUESTS" ]; then
  echo "Expected $REQUESTS concurrent rate-limit sessions in PgSleep; observed $waiting." >&2
  exit 1
fi

for pid in "${PIDS[@]}"; do
  wait "$pid"
done
PIDS=()

allowed_count=0
denied_count=0
for output_file in "$OUT_DIR"/request-*.out; do
  while IFS= read -r result; do
    [ -n "$result" ] || continue
    case "$result" in
      true:0)
        allowed_count=$((allowed_count + 1))
        ;;
      false:[1-9]*)
        denied_count=$((denied_count + 1))
        ;;
      *)
        echo "Unexpected rate-limit response: $result" >&2
        exit 1
        ;;
    esac
  done < "$output_file"
done

test "$allowed_count" -eq "$MAX_ATTEMPTS"
test "$denied_count" -eq "$((REQUESTS - MAX_ATTEMPTS))"

stored_attempts="$(psql "$DB_URL" -X -q -Atc "select attempts from public.business_assessment_rate_limits where scope='$SCOPE' and identifier_hash='$IDENTIFIER_HASH';")"
test "$stored_attempts" = "$REQUESTS"

# Prove an expired time window starts a fresh counter, rather than carrying the
# previous attempt count into the next hour.
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
update public.business_assessment_rate_limits
   set window_started_at = pg_catalog.now() - interval '61 seconds'
 where scope = '$SCOPE'
   and identifier_hash = '$IDENTIFIER_HASH';
SQL

reset_result="$(PGAPPNAME=bof-rate-limit-window-reset psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -Atc "set role service_role; select allowed::text || ':' || retry_after_seconds::text from public.take_business_assessment_rate_limit('$SCOPE', '$IDENTIFIER_HASH', $MAX_ATTEMPTS, 60);")"
test "$reset_result" = "true:0"

reset_attempts="$(psql "$DB_URL" -X -q -Atc "select attempts from public.business_assessment_rate_limits where scope='$SCOPE' and identifier_hash='$IDENTIFIER_HASH';")"
test "$reset_attempts" = "1"

echo "BOF rate-limit concurrency test passed: $REQUESTS simultaneous requests produced exactly $allowed_count allowed and $denied_count denied; stored attempts matched, and an expired window reset to one."
