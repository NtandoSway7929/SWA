begin;

alter table public.swayphics_cookie_consent_events
  alter column policy_version set default '2026-12-10';

comment on column public.swayphics_cookie_consent_events.policy_version is
  'Version date of the published Cookie Policy shown when the visitor made the consent decision.';

commit;
