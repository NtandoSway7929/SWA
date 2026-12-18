-- Reuse the existing private, atomic business rate-limit store for newsletter abuse controls.
-- The public newsletter Edge Function invokes the RPC with the service-role key.
-- No new rate-limit table or external provider is introduced.

alter table public.business_assessment_rate_limits
    drop constraint if exists business_assessment_rate_limits_scope_check;

alter table public.business_assessment_rate_limits
    add constraint business_assessment_rate_limits_scope_check
    check (
        scope = any (
            array[
                'assessment_ip'::text,
                'contact_ip'::text,
                'contact_email'::text,
                'testimonial_ip'::text,
                'newsletter_ip'::text,
                'newsletter_email'::text
            ]
        )
    );
-- The existing RPC validates scope names internally as well as through the table
-- constraint. Extend that validation without changing its atomic counter logic.
create or replace function public.take_business_assessment_rate_limit(
    p_scope text,
    p_identifier_hash text,
    p_max_attempts integer,
    p_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
set search_path = ''
as $function$
declare
    v_attempts integer;
    v_window_started_at timestamptz;
    v_retry_after integer;
begin
    if p_scope not in (
        'assessment_ip',
        'contact_ip',
        'contact_email',
        'testimonial_ip',
        'newsletter_ip',
        'newsletter_email'
    )
       or p_identifier_hash !~ '^[a-f0-9]{64}$'
       or p_max_attempts < 1 or p_max_attempts > 100
       or p_window_seconds < 60 or p_window_seconds > 604800 then
        raise exception 'Invalid rate limit parameters.' using errcode = '22023';
    end if;

    delete from public.business_assessment_rate_limits
    where window_started_at < now() - interval '2 days';

    insert into public.business_assessment_rate_limits as current_limit
        (scope, identifier_hash, attempts, window_started_at)
    values
        (p_scope, p_identifier_hash, 1, now())
    on conflict (scope, identifier_hash) do update
        set attempts = case
                when current_limit.window_started_at <= now() - make_interval(secs => p_window_seconds)
                    then 1
                else current_limit.attempts + 1
            end,
            window_started_at = case
                when current_limit.window_started_at <= now() - make_interval(secs => p_window_seconds)
                    then now()
                else current_limit.window_started_at
            end
    returning current_limit.attempts, current_limit.window_started_at
        into v_attempts, v_window_started_at;

    v_retry_after := greatest(
        1,
        ceil(extract(epoch from (
            v_window_started_at + make_interval(secs => p_window_seconds) - now()
        )))::integer
    );

    return query
        select
            v_attempts <= p_max_attempts,
            case when v_attempts <= p_max_attempts then 0 else v_retry_after end;
end;
$function$;
