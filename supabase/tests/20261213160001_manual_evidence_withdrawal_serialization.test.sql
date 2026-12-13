-- Database contract for serialized manual evidence and consent withdrawal writes.
-- Run after 20261213160000_serialize_manual_evidence_withdrawal.sql.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(5);

select extensions.has_function(
    'public',
    'guard_bof_manual_evidence_consent_write',
    array[]::text[],
    'a shared database guard serializes evidence and withdrawal inserts'
);

select extensions.ok(
    (select p.prosecdef and p.provolatile = 'v'
       from pg_proc as p
      where p.oid = 'public.guard_bof_manual_evidence_consent_write()'::regprocedure)
    and exists (
        select 1
          from pg_proc as p
         where p.oid = 'public.guard_bof_manual_evidence_consent_write()'::regprocedure
           and coalesce(array_to_string(p.proconfig, ','), '') ilike '%search_path=%'
           and coalesce(array_to_string(p.proconfig, ','), '') ilike '%""%'
    ),
    'the shared guard is SECURITY DEFINER with an explicitly empty search path'
);

select extensions.ok(
    (select p.provolatile = 'v'
       from pg_proc as p
      where p.oid = 'public.guard_bof_manual_evidence_consent_write()'::regprocedure),
    'the trigger guard remains VOLATILE so post-lock checks use a fresh READ COMMITTED snapshot'
);

select extensions.ok(
    exists (
        select 1 from pg_trigger
         where tgrelid = 'public.business_assessment_manual_evidence'::regclass
           and tgname = 'bof_00_serialize_manual_evidence_insert'
           and not tgisinternal
           and (tgtype & 2) = 2
           and (tgtype & 4) = 4
    ),
    'manual evidence inserts acquire the shared assessment lock before insertion'
);

select extensions.ok(
    exists (
        select 1 from pg_trigger
         where tgrelid = 'public.business_assessment_manual_evidence_withdrawals'::regclass
           and tgname = 'bof_00_serialize_manual_evidence_withdrawal_insert'
           and not tgisinternal
           and (tgtype & 2) = 2
           and (tgtype & 4) = 4
    ),
    'withdrawal inserts acquire the same shared assessment lock before insertion'
);

select * from extensions.finish();
rollback;
