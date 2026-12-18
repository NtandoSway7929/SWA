begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(13);

insert into public.business_assessments (
    id,
    assessment_version,
    status,
    business_name,
    industry,
    business_profile,
    responses,
    findings,
    report,
    submission_key
) values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccf1',
    'bof-contact-replay-test-v1',
    'completed',
    'Synthetic Contact Replay Co',
    'Retail',
    '{}'::jsonb,
    '[]'::jsonb,
    '[]'::jsonb,
    '{}'::jsonb,
    'dddddddd-dddd-4ddd-8ddd-ddddddddddf1'
);

create temporary table first_contact as
select public.request_business_assessment_contact(
    'cccccccc-cccc-4ccc-8ccc-ccccccccccf1',
    'dddddddd-dddd-4ddd-8ddd-ddddddddddf1',
    'Synthetic Contact',
    'synthetic-contact@example.test',
    '+27110000001',
    'whatsapp',
    'Please call after 2pm.',
    'contact-notice-test-v1'
) as enquiry_id;

create temporary table replay_contact as
select public.request_business_assessment_contact(
    'cccccccc-cccc-4ccc-8ccc-ccccccccccf1',
    'dddddddd-dddd-4ddd-8ddd-ddddddddddf1',
    'Synthetic Contact',
    'synthetic-contact@example.test',
    '+27110000001',
    'whatsapp',
    'Please call after 2pm.',
    'contact-notice-test-v1'
) as enquiry_id;

select extensions.ok(
    (select enquiry_id is not null from first_contact),
    'the first synthetic contact request creates an enquiry'
);
select extensions.is(
    (select enquiry_id from first_contact),
    (select enquiry_id from replay_contact),
    'an identical contact-request replay returns the original enquiry ID'
);
select extensions.is(
    (select count(*)::integer from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    1,
    'an identical replay does not create a duplicate enquiry'
);
select extensions.is(
    (select name from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'Synthetic Contact'::text,
    'the original contact name is stored'
);
select extensions.is(
    (select email from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'synthetic-contact@example.test'::text,
    'the original contact email is stored'
);
select extensions.is(
    (select phone from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    '+27110000001'::text,
    'the original contact phone is stored'
);
select extensions.ok(
    (select message like '%Preferred contact method: whatsapp%'
       from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'the preferred contact method is retained in the enquiry message'
);
select extensions.ok(
    (select message like '%Please call after 2pm.%'
       from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'the respondent message is retained in the enquiry'
);
select extensions.ok(
    (select contact_requested from public.business_assessments
      where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'the assessment is marked as having a contact request'
);
select extensions.is(
    (select status from public.business_assessments
      where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'contact_requested'::text,
    'the assessment status advances to contact_requested'
);

create temporary table changed_payload_replay as
select public.request_business_assessment_contact(
    'cccccccc-cccc-4ccc-8ccc-ccccccccccf1',
    'dddddddd-dddd-4ddd-8ddd-ddddddddddf1',
    'Changed Synthetic Contact',
    'changed-contact@example.test',
    '+27110000002',
    'email',
    'Updated contact details.',
    'contact-notice-test-v1'
) as enquiry_id;

select extensions.is(
    (select enquiry_id from first_contact),
    (select enquiry_id from changed_payload_replay),
    'a changed-payload retry remains bound to the assessment existing enquiry'
);
select extensions.is(
    (select count(*)::integer from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    1,
    'a changed-payload retry still does not create a second enquiry'
);
select extensions.is(
    (select name || '|' || email || '|' || phone || '|' || message
       from public.website_enquiries
      where assessment_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccf1'),
    'Synthetic Contact|synthetic-contact@example.test|+27110000001|Business Opportunity Finder assessment reference: cccccccc-cccc-4ccc-8ccc-ccccccccccf1

Preferred contact method: whatsapp

Please call after 2pm.'::text,
    'the first contact request remains unchanged when a later payload differs'
);

select * from extensions.finish();
rollback;
