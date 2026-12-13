-- Reject NULL and out-of-range rate-limit arguments explicitly.
-- The RPC is service_role-only, but defensive validation ensures malformed internal
-- calls cannot create unusable buckets or return a NULL allow/deny decision.

create or replace function public.take_business_assessment_rate_limit(
    p_scope text,
    p_identifier_hash text,
    p_max_attempts integer,
    p_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = ''
as $rate_limit$
declare
    v_attempts integer;
    v_window_started_at timestamptz;
    v_retry_after integer;
begin
    if p_scope is null
       or p_scope not in ('assessment_ip', 'contact_ip', 'contact_email')
       or p_identifier_hash is null
       or p_identifier_hash !~ '^[a-f0-9]{64}$'
       or p_max_attempts is null
       or p_max_attempts < 1 or p_max_attempts > 100
       or p_window_seconds is null
       or p_window_seconds < 60 or p_window_seconds > 604800 then
        raise exception 'Invalid rate limit parameters.' using errcode = '22023';
    end if;

    -- The largest accepted rate-limit window is seven days. Keep a full extra day
    -- before housekeeping removes a bucket, so no active supported window is reset.
    delete from public.business_assessment_rate_limits
     where window_started_at < pg_catalog.now() - interval '8 days';

    insert into public.business_assessment_rate_limits as current_limit
        (scope, identifier_hash, attempts, window_started_at)
    values
        (p_scope, p_identifier_hash, 1, pg_catalog.now())
    on conflict (scope, identifier_hash) do update
        set attempts = case
                when current_limit.window_started_at
                    <= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds)
                    then 1
                else current_limit.attempts + 1
            end,
            window_started_at = case
                when current_limit.window_started_at
                    <= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds)
                    then pg_catalog.now()
                else current_limit.window_started_at
            end
    returning current_limit.attempts, current_limit.window_started_at
        into v_attempts, v_window_started_at;

    v_retry_after := greatest(
        1,
        ceil(extract(epoch from (
            v_window_started_at
            + pg_catalog.make_interval(secs => p_window_seconds)
            - pg_catalog.now()
        )))::integer
    );

    return query
        select
            v_attempts <= p_max_attempts,
            case when v_attempts <= p_max_attempts then 0 else v_retry_after end;
end;
$rate_limit$;

revoke all on function public.take_business_assessment_rate_limit(text, text, integer, integer)
    from public, anon, authenticated;
grant execute on function public.take_business_assessment_rate_limit(text, text, integer, integer)
    to service_role;

comment on function public.take_business_assessment_rate_limit(text, text, integer, integer) is
    'Atomically increments a server-side HMAC rate-limit bucket. Requires non-NULL scope, 64-character lowercase hexadecimal identifier hash, max attempts 1–100 and window 60–604800 seconds.';
