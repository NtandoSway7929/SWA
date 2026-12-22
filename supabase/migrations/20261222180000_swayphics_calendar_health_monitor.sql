-- Swayphics Google Calendar health monitoring.
-- Runs daily at 06:00 Africa/Johannesburg (04:00 UTC), records safe diagnostics,
-- and emails the active owner only on incident transitions or pending-alert retries.

begin;

create table if not exists public.swayphics_calendar_health_checks (
    id uuid primary key default gen_random_uuid(),
    checked_at timestamptz not null default clock_timestamp(),
    status text not null
        check (status in ('connected', 'error', 'incomplete', 'not_configured')),
    diagnostic_code text
        check (diagnostic_code is null or diagnostic_code ~ '^[A-Z0-9_]{1,80}$'),
    provider_error_code text
        check (provider_error_code is null or provider_error_code ~ '^[a-z_]{1,48}$'),
    http_status integer
        check (http_status is null or http_status between 100 and 599),
    busy_interval_count integer
        check (busy_interval_count is null or busy_interval_count >= 0),
    alert_kind text
        check (alert_kind is null or alert_kind in ('failure', 'recovery')),
    alert_correlation_id uuid,
    alert_delivery_status text not null default 'not_required'
        check (alert_delivery_status in ('not_required', 'pending', 'sent', 'failed')),
    alert_sent_at timestamptz,
    alert_error_code text
        check (alert_error_code is null or alert_error_code ~ '^[A-Z0-9_]{1,80}$'),
    created_at timestamptz not null default now()
);

create index if not exists swayphics_calendar_health_checked_at_idx
    on public.swayphics_calendar_health_checks (checked_at desc);

alter table public.swayphics_calendar_health_checks enable row level security;

revoke all on table public.swayphics_calendar_health_checks
    from public, anon;

grant select on table public.swayphics_calendar_health_checks to authenticated;
grant all on table public.swayphics_calendar_health_checks to service_role;

drop policy if exists "Active Swayphics admins can read Calendar health history"
    on public.swayphics_calendar_health_checks;

create policy "Active Swayphics admins can read Calendar health history"
    on public.swayphics_calendar_health_checks
    for select to authenticated
    using (
        exists (
            select 1
            from public.admin_users a
            where a.user_id = (select auth.uid())
              and a.active = true
              and a.role in ('owner', 'team_member')
        )
    );

comment on table public.swayphics_calendar_health_checks is
    'Safe, non-secret operational history for the Swayphics Google Calendar connection monitor.';

create table if not exists innerme_private.swayphics_calendar_health_token_hashes (
    token_hash bytea primary key,
    created_at timestamptz not null default now()
);

alter table innerme_private.swayphics_calendar_health_token_hashes
    enable row level security;

revoke all on table innerme_private.swayphics_calendar_health_token_hashes
    from public, anon, authenticated;

grant usage on schema innerme_private to service_role;
grant select on table innerme_private.swayphics_calendar_health_token_hashes
    to service_role;

create or replace function public.verify_swayphics_calendar_health_token(p_token text)
returns boolean
language sql
security definer
set search_path = ''
as $$
    select coalesce(
        p_token is not null
        and length(p_token) = 64
        and exists (
            select 1
            from innerme_private.swayphics_calendar_health_token_hashes h
            where h.token_hash = extensions.digest(p_token, 'sha256')
        ),
        false
    );
$$;

revoke all on function public.verify_swayphics_calendar_health_token(text)
    from public, anon, authenticated;

grant execute on function public.verify_swayphics_calendar_health_token(text)
    to service_role;

do $$
declare
    v_token text;
    v_job_id bigint;
begin
    select decrypted_secret
      into v_token
      from vault.decrypted_secrets
     where name = 'swayphics_calendar_health_cron_token'
     order by created_at desc
     limit 1;

    if v_token is null then
        v_token := encode(extensions.gen_random_bytes(32), 'hex');
        perform vault.create_secret(
            v_token,
            'swayphics_calendar_health_cron_token',
            'Private bearer token used only by the Swayphics Google Calendar health monitor.'
        );
    end if;

    insert into innerme_private.swayphics_calendar_health_token_hashes (token_hash)
    values (extensions.digest(v_token, 'sha256'))
    on conflict do nothing;

    for v_job_id in
        select jobid
        from cron.job
        where jobname = 'swayphics-calendar-health-check'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    -- pg_cron uses UTC on this project: 04:00 UTC = 06:00 SAST.
    perform cron.schedule(
        'swayphics-calendar-health-check',
        '0 4 * * *',
        $cron$
            select net.http_post(
                url := 'https://sqifhribgsqfaxgtobsa.supabase.co/functions/v1/swayphics-calendar-health',
                headers := jsonb_build_object(
                    'Content-Type', 'application/json',
                    'apikey', 'sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB',
                    'Authorization',
                        'Bearer ' || (
                            select decrypted_secret
                            from vault.decrypted_secrets
                            where name = 'swayphics_calendar_health_cron_token'
                            order by created_at desc
                            limit 1
                        )
                ),
                body := '{}'::jsonb,
                timeout_milliseconds := 45000
            );
        $cron$
    );
end;
$$;

commit;
