begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(11);

select extensions.ok(
  (select relrowsecurity
   from pg_class
   where oid = 'public.swayphics_bookings'::regclass),
  'appointment records have row level security enabled'
);

select extensions.ok(
  not has_table_privilege('anon', 'public.swayphics_bookings', 'select'),
  'anonymous visitors cannot read appointment records'
);

select extensions.ok(
  has_table_privilege('authenticated', 'public.swayphics_bookings', 'select'),
  'authenticated role has the read grant required by the dashboard'
);

select extensions.ok(
  not has_table_privilege('authenticated', 'public.swayphics_bookings', 'insert')
  and not has_table_privilege('authenticated', 'public.swayphics_bookings', 'update')
  and not has_table_privilege('authenticated', 'public.swayphics_bookings', 'delete'),
  'authenticated admins receive no direct booking write privileges'
);

select extensions.ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'swayphics_bookings'
      and policyname = 'Swayphics admins can view appointments'
      and cmd = 'SELECT'
      and roles @> array['authenticated']::name[]
  ),
  'the select policy is restricted to authenticated administrators'
);

insert into auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
(
    '99999999-9999-4999-8999-999999999981',
    'authenticated', 'authenticated', 'appointments-admin@example.invalid', '', now(),
    '{}'::jsonb, '{}'::jsonb, now(), now()
),
(
    '99999999-9999-4999-8999-999999999982',
    'authenticated', 'authenticated', 'appointments-nonadmin@example.invalid', '', now(),
    '{}'::jsonb, '{}'::jsonb, now(), now()
);

insert into public.admin_users (user_id, full_name, email, role, active)
values (
    '99999999-9999-4999-8999-999999999981',
    'Appointments RLS QA Admin',
    'appointments-admin@example.invalid',
    'owner',
    true
);

insert into public.swayphics_bookings (
    id, booking_reference, appointment_type, full_name, email,
    starts_at, ends_at, privacy_acknowledged_at, status, discussion_channel
) values (
    '99999999-9999-4999-8999-999999999983',
    'SW-APPT-RLS-QA',
    'introductory-consultation',
    'Appointments RLS QA Contact',
    'appointments-contact@example.invalid',
    '2031-01-06 10:00:00+02',
    '2031-01-06 10:30:00+02',
    now(),
    'confirmed',
    'google-meet'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '99999999-9999-4999-8999-999999999981', true);

select extensions.is(
  (select count(*)::integer
   from public.swayphics_bookings
   where id = '99999999-9999-4999-8999-999999999983'),
  1,
  'an active Swayphics administrator can read an appointment'
);

select extensions.throws_ok(
  $$insert into public.swayphics_bookings (
      booking_reference, appointment_type, full_name, email,
      starts_at, ends_at, privacy_acknowledged_at
    ) values (
      'SW-APPT-RLS-DENIED',
      'introductory-consultation',
      'Blocked Dashboard Write',
      'blocked@example.invalid',
      '2031-01-06 11:00:00+02',
      '2031-01-06 11:30:00+02',
      now()
    )$$,
  '42501',
  null,
  'an administrator cannot insert bookings directly'
);

select extensions.throws_ok(
  $$update public.swayphics_bookings
    set notes = 'dashboard write must be blocked'
    where id = '99999999-9999-4999-8999-999999999983'$$,
  '42501',
  null,
  'an administrator cannot update bookings directly'
);

select extensions.throws_ok(
  $$delete from public.swayphics_bookings
    where id = '99999999-9999-4999-8999-999999999983'$$,
  '42501',
  null,
  'an administrator cannot delete bookings directly'
);

select set_config('request.jwt.claim.sub', '99999999-9999-4999-8999-999999999982', true);

select extensions.is_empty(
  $$select id
    from public.swayphics_bookings
    where id = '99999999-9999-4999-8999-999999999983'$$,
  'an authenticated user without an active Swayphics admin record cannot read appointments'
);

reset role;
set local role anon;

select extensions.throws_ok(
  $select * from public.swayphics_bookings$,
  '42501',
  null,
  'anonymous role cannot read appointments even if it has the public API key'
);

select * from extensions.finish();
rollback;
