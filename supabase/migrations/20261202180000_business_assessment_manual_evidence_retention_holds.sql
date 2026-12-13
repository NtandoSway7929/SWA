-- Phase 4: administrator-controlled retention holds for manual evidence.
-- Staging branch migration. Authenticated users cannot directly update evidence rows.

create table public.business_assessment_manual_evidence_retention_events (
    id uuid primary key default gen_random_uuid(),
    evidence_id uuid not null
        references public.business_assessment_manual_evidence(id) on delete cascade,
    assessment_id uuid not null
        references public.business_assessments(id) on delete cascade,
    action text not null check (action in ('hold_set', 'hold_released')),
    hold_until timestamptz,
    reason text not null
        check (char_length(btrim(reason)) between 20 and 500),
    performed_by uuid not null references auth.users(id) on delete restrict,
    performed_at timestamptz not null default statement_timestamp()
);

create index business_assessment_manual_evidence_retention_events_evidence_idx
    on public.business_assessment_manual_evidence_retention_events
       (evidence_id, performed_at desc);

alter table public.business_assessment_manual_evidence_retention_events
    enable row level security;

revoke all on table public.business_assessment_manual_evidence_retention_events
    from public, anon, authenticated;
grant select on table public.business_assessment_manual_evidence_retention_events
    to authenticated;
grant all on table public.business_assessment_manual_evidence_retention_events
    to service_role;

create policy "Swayphics admins can view retention hold audit events"
    on public.business_assessment_manual_evidence_retention_events
    for select
    to authenticated
    using (public.is_swayphics_admin());

create or replace function public.set_business_assessment_manual_evidence_retention_hold(
    p_evidence_id uuid,
    p_hold_until timestamptz,
    p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_user_id uuid := auth.uid();
    v_evidence public.business_assessment_manual_evidence%rowtype;
    v_event_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.'
            using errcode = '42501';
    end if;

    if p_reason is null or char_length(btrim(p_reason)) not between 20 and 500 then
        raise exception 'A retention-hold reason between 20 and 500 characters is required.'
            using errcode = '22023';
    end if;

    if p_hold_until is null or p_hold_until <= pg_catalog.clock_timestamp() then
        raise exception 'The retention hold expiry must be in the future.'
            using errcode = '22023';
    end if;

    select evidence.*
      into v_evidence
      from public.business_assessment_manual_evidence as evidence
     where evidence.id = p_evidence_id
     for update;

    if not found then
        raise exception 'Manual evidence record not found.'
            using errcode = 'P0002';
    end if;

    if p_hold_until <= v_evidence.created_at then
        raise exception 'The retention hold expiry must be later than the evidence creation time.'
            using errcode = '22023';
    end if;

    if v_evidence.retention_hold_until is not null
       and v_evidence.retention_hold_until > pg_catalog.clock_timestamp() then
        raise exception 'An active retention hold already exists. Release it before setting another.'
            using errcode = 'P0001';
    end if;

    update public.business_assessment_manual_evidence
       set retention_hold_until = p_hold_until,
           retention_hold_reason = btrim(p_reason),
           retention_hold_set_by = v_user_id,
           retention_hold_set_at = pg_catalog.statement_timestamp()
     where id = p_evidence_id;

    insert into public.business_assessment_manual_evidence_retention_events
        (evidence_id, assessment_id, action, hold_until, reason, performed_by)
    values
        (v_evidence.id, v_evidence.assessment_id, 'hold_set',
         p_hold_until, btrim(p_reason), v_user_id)
    returning id into v_event_id;

    return v_event_id;
end;
$function$;

create or replace function public.release_business_assessment_manual_evidence_retention_hold(
    p_evidence_id uuid,
    p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_user_id uuid := auth.uid();
    v_evidence public.business_assessment_manual_evidence%rowtype;
    v_event_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.'
            using errcode = '42501';
    end if;

    if p_reason is null or char_length(btrim(p_reason)) not between 20 and 500 then
        raise exception 'A release reason between 20 and 500 characters is required.'
            using errcode = '22023';
    end if;

    select evidence.*
      into v_evidence
      from public.business_assessment_manual_evidence as evidence
     where evidence.id = p_evidence_id
     for update;

    if not found then
        raise exception 'Manual evidence record not found.'
            using errcode = 'P0002';
    end if;

    if v_evidence.retention_hold_until is null then
        raise exception 'No retention hold is currently recorded for this evidence.'
            using errcode = 'P0001';
    end if;

    insert into public.business_assessment_manual_evidence_retention_events
        (evidence_id, assessment_id, action, hold_until, reason, performed_by)
    values
        (v_evidence.id, v_evidence.assessment_id, 'hold_released',
         v_evidence.retention_hold_until, btrim(p_reason), v_user_id)
    returning id into v_event_id;

    update public.business_assessment_manual_evidence
       set retention_hold_until = null,
           retention_hold_reason = null,
           retention_hold_set_by = null,
           retention_hold_set_at = null
     where id = p_evidence_id;

    return v_event_id;
end;
$function$;

revoke all on function public.set_business_assessment_manual_evidence_retention_hold(uuid, timestamptz, text)
    from public, anon;
revoke all on function public.release_business_assessment_manual_evidence_retention_hold(uuid, text)
    from public, anon;
grant execute on function public.set_business_assessment_manual_evidence_retention_hold(uuid, timestamptz, text)
    to authenticated;
grant execute on function public.release_business_assessment_manual_evidence_retention_hold(uuid, text)
    to authenticated;

comment on table public.business_assessment_manual_evidence_retention_events is
    'Administrator audit history for setting and releasing temporary retention holds on manual evidence. Events are readable only by active Swayphics admins.';
comment on function public.set_business_assessment_manual_evidence_retention_hold(uuid, timestamptz, text) is
    'Sets a documented future retention hold on one manual evidence row. Requires an active Swayphics admin; records actor and event atomically.';
comment on function public.release_business_assessment_manual_evidence_retention_hold(uuid, text) is
    'Releases a recorded retention hold with a mandatory reason. Requires an active Swayphics admin and records the release event atomically.';
