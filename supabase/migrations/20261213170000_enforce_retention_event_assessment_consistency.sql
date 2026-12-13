-- Prevent retention-hold audit events from pairing evidence with another assessment.
-- Separate single-column foreign keys only prove that both referenced rows exist;
-- this composite relationship proves that the evidence belongs to the named assessment.

alter table public.business_assessment_manual_evidence
    add constraint bame_id_assessment_unique
    unique (id, assessment_id);

alter table public.business_assessment_manual_evidence_retention_events
    add constraint bamer_evidence_assessment_fkey
    foreign key (evidence_id, assessment_id)
    references public.business_assessment_manual_evidence (id, assessment_id)
    on delete cascade
    not valid;

alter table public.business_assessment_manual_evidence_retention_events
    validate constraint bamer_evidence_assessment_fkey;

comment on constraint bamer_evidence_assessment_fkey
    on public.business_assessment_manual_evidence_retention_events is
    'Ensures each retention audit event identifies the assessment that owns its evidence row.';
