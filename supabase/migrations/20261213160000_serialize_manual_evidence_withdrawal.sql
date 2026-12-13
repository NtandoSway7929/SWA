-- Serialize manual evidence capture and consent withdrawal on the parent assessment.
-- Both writers lock the same assessment row before checking consent state. The lock
-- is held until transaction end, so a waiting writer sees the earlier committed write.
-- This closes the race that independent RLS EXISTS checks cannot prevent.

create or replace function public.guard_bof_manual_evidence_consent_write()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $bof_consent_guard$
declare
    v_business_profile jsonb;
begin
    -- Serialize evidence and withdrawal writes through one stable parent-row lock.
    -- VOLATILE is intentional: the post-lock SELECT must take a fresh READ COMMITTED snapshot.
    select assessment.business_profile
      into v_business_profile
      from public.business_assessments as assessment
     where assessment.id = new.assessment_id
     for update;

    if not found then
        raise exception 'The business assessment does not exist.'
            using errcode = '23503';
    end if;

    if v_business_profile #>> '{public_presence,inspection_consent}' is distinct from 'true'
       or v_business_profile #>> '{public_presence,inspection_consent_version}'
            is distinct from 'bof-public-presence-manual-v2' then
        raise exception 'Current manual public-presence consent is not available.'
            using errcode = 'P0001';
    end if;

    if tg_table_name = 'business_assessment_manual_evidence' then
        -- This check runs after the parent lock is acquired. If a withdrawal
        -- committed while this insert waited, the new statement snapshot sees it.
        if exists (
            select 1
              from public.business_assessment_manual_evidence_withdrawals as withdrawal
             where withdrawal.assessment_id = new.assessment_id
        ) then
            raise exception 'Manual evidence is blocked because consent was withdrawn.'
                using errcode = 'P0001';
        end if;
    elsif tg_table_name <> 'business_assessment_manual_evidence_withdrawals' then
        raise exception 'Unexpected table for the manual evidence consent guard.'
            using errcode = '22023';
    end if;

    return new;
end;
$bof_consent_guard$;

revoke all on function public.guard_bof_manual_evidence_consent_write()
    from public, anon, authenticated;

drop trigger if exists bof_00_serialize_manual_evidence_insert
    on public.business_assessment_manual_evidence;
create trigger bof_00_serialize_manual_evidence_insert
    before insert on public.business_assessment_manual_evidence
    for each row
    execute function public.guard_bof_manual_evidence_consent_write();

drop trigger if exists bof_00_serialize_manual_evidence_withdrawal_insert
    on public.business_assessment_manual_evidence_withdrawals;
create trigger bof_00_serialize_manual_evidence_withdrawal_insert
    before insert on public.business_assessment_manual_evidence_withdrawals
    for each row
    execute function public.guard_bof_manual_evidence_consent_write();

comment on function public.guard_bof_manual_evidence_consent_write() is
    'Locks the parent assessment for manual evidence and withdrawal inserts, then re-checks consent and withdrawal state to serialize the two operations.';
