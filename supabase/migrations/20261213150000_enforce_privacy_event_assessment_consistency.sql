-- Keep the assessment identity on each privacy audit event consistent with
-- the assessment linked to its parent privacy request.
alter table public.business_assessment_privacy_requests
    add constraint business_assessment_privacy_requests_id_assessment_unique
    unique (id, assessment_id);

alter table public.business_assessment_privacy_request_events
    add constraint business_assessment_privacy_request_events_request_assessment_fkey
    foreign key (request_id, assessment_id)
    references public.business_assessment_privacy_requests (id, assessment_id)
    on delete cascade
    not valid;

alter table public.business_assessment_privacy_request_events
    validate constraint business_assessment_privacy_request_events_request_assessment_fkey;

comment on constraint business_assessment_privacy_request_events_request_assessment_fkey
    on public.business_assessment_privacy_request_events is
    'Ensures each privacy audit event references the same assessment as its parent request.';
