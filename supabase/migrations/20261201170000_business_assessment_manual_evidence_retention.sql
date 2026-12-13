-- Evidence-only retention for the provider-free BOF manual review ledger.
-- The 90-day period starts at the database-created timestamp, not the reviewer-supplied observed_at.
-- This migration does not purge assessments, enquiries, leads, proposals or transaction records.

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

alter table public.business_assessment_manual_evidence
    add column expires_at timestamptz,
    add column retention_hold_until timestamptz,
    add column retention_hold_reason text,
    add column retention_hold_set_by uuid
        references auth.users(id) on delete set null,
    add column retention_hold_set_at timestamptz,
    add constraint business_assessment_manual_evidence_retention_hold_check
        check (
            (
                retention_hold_until is null
                and retention_hold_reason is null
                and retention_hold_set_at is null
                and retention_hold_set_by is null
            )
            or (
                retention_hold_until is not null
                and retention_hold_until > created_at
                and retention_hold_reason is not null
                and char_length(btrim(retention_hold_reason)) between 20 and 500
                and retention_hold_set_at is not null
            )
        );

create index business_assessment_manual_evidence_expires_at_idx
    on public.business_assessment_manual_evidence (expires_at);

-- Treat capture time and expiry as database-owned values. INSERT payloads cannot
-- backdate them, and later privileged updates cannot shift the 90-day expiry.
create or replace function public.stamp_business_assessment_manual_evidence_created_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
    if tg_op = 'INSERT' then
        new.created_at := pg_catalog.statement_timestamp();
        new.expires_at := new.created_at + interval '90 days';
    else
        new.created_at := old.created_at;
        new.expires_at := coalesce(
            old.expires_at,
            old.created_at + interval '90 days'
        );
    end if;
    return new;
end;
$function$;

revoke all on function public.stamp_business_assessment_manual_evidence_created_at()
    from public, anon, authenticated;

drop trigger if exists business_assessment_manual_evidence_stamp_created_at
    on public.business_assessment_manual_evidence;
create trigger business_assessment_manual_evidence_stamp_created_at
    before insert or update on public.business_assessment_manual_evidence
    for each row
    execute function public.stamp_business_assessment_manual_evidence_created_at();

comment on function public.stamp_business_assessment_manual_evidence_created_at() is
    'Stamps evidence creation time on insert and prevents later updates from shifting the 90-day expiry.';

-- Backfill any rows that existed before this retention migration, then require expiry.
update public.business_assessment_manual_evidence
   set expires_at = created_at + interval '90 days'
 where expires_at is null;

alter table public.business_assessment_manual_evidence
    alter column expires_at set not null;

comment on column public.business_assessment_manual_evidence.expires_at is
    'Database-triggered expiry exactly 90 days after database created_at. This policy applies only to manual evidence rows.';
comment on column public.business_assessment_manual_evidence.retention_hold_until is
    'Temporary, documented exception to routine expiry. Rows are purge-eligible after this timestamp if already expired.';
comment on column public.business_assessment_manual_evidence.retention_hold_reason is
    'Reason for the temporary retention hold. Keep to a lawful, specific need; do not put unnecessary personal information here.';

create or replace function public.purge_expired_business_assessment_manual_evidence(
    p_batch_size integer default 1000
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_deleted bigint;
    v_now timestamptz := clock_timestamp();
begin
    if p_batch_size is null or p_batch_size < 1 or p_batch_size > 5000 then
        raise exception 'Batch size must be between 1 and 5000.'
            using errcode = '22023';
    end if;

    with expired_rows as (
        select evidence.id
          from public.business_assessment_manual_evidence as evidence
         where evidence.expires_at <= v_now
           and (
               evidence.retention_hold_until is null
               or evidence.retention_hold_until <= v_now
           )
         order by evidence.expires_at asc, evidence.id asc
         limit p_batch_size
         for update skip locked
    )
    delete from public.business_assessment_manual_evidence as evidence
     using expired_rows
     where evidence.id = expired_rows.id;

    get diagnostics v_deleted = row_count;
    return v_deleted;
end;
$function$;

revoke all on function public.purge_expired_business_assessment_manual_evidence(integer)
    from public, anon, authenticated;
grant execute on function public.purge_expired_business_assessment_manual_evidence(integer)
    to service_role;

comment on function public.purge_expired_business_assessment_manual_evidence(integer) is
    'Deletes up to the requested number of manual evidence rows whose generated 90-day expiry has passed, excluding active documented retention holds. Scheduled daily by pg_cron.';

-- Replace the named job on re-apply so the schedule remains idempotent.
do $schedule$
declare
    v_job_id bigint;
begin
    for v_job_id in
        select jobid
          from cron.job
         where jobname = 'business-assessment-manual-evidence-retention-daily'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'business-assessment-manual-evidence-retention-daily',
        '15 2 * * *',
        'select public.purge_expired_business_assessment_manual_evidence(1000);'
    );
end;
$schedule$;
