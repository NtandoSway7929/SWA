-- Prospect portal access, permissions and lead-to-client onboarding transfer.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(17);

select extensions.has_table('public', 'swayphics_lead_portal_tokens',
    'prospect portal token records are stored in a dedicated table');
select extensions.has_table('public', 'swayphics_lead_portal_onboarding',
    'prospect onboarding is stored against the lead before conversion');
select extensions.ok(
    (select relrowsecurity from pg_class where oid='public.swayphics_lead_portal_tokens'::regclass),
    'prospect portal tokens have row-level security enabled'
);
select extensions.ok(
    (select relrowsecurity from pg_class where oid='public.swayphics_lead_portal_onboarding'::regclass),
    'prospect onboarding has row-level security enabled'
);
select extensions.ok(
    has_table_privilege('authenticated','public.swayphics_lead_portal_tokens','SELECT')
    and not has_table_privilege('anon','public.swayphics_lead_portal_tokens','SELECT')
    and not has_table_privilege('authenticated','public.swayphics_lead_portal_tokens','INSERT')
    and not has_table_privilege('authenticated','public.swayphics_lead_portal_tokens','UPDATE')
    and not has_table_privilege('authenticated','public.swayphics_lead_portal_tokens','DELETE'),
    'admins can inspect prospect token metadata but cannot mutate tokens directly'
);
select extensions.ok(
    has_table_privilege('authenticated','public.swayphics_lead_portal_onboarding','SELECT')
    and not has_table_privilege('anon','public.swayphics_lead_portal_onboarding','SELECT')
    and not has_table_privilege('authenticated','public.swayphics_lead_portal_onboarding','INSERT')
    and not has_table_privilege('authenticated','public.swayphics_lead_portal_onboarding','UPDATE'),
    'prospect onboarding is admin-readable but writes are restricted to token RPCs'
);
select extensions.ok(
    has_function_privilege('anon','public.get_swayphics_lead_portal(text)','EXECUTE')
    and has_function_privilege('anon','public.get_swayphics_lead_onboarding(text)','EXECUTE')
    and has_function_privilege('anon','public.save_swayphics_lead_onboarding(text,jsonb,boolean)','EXECUTE')
    and has_function_privilege('anon','public.respond_swayphics_lead_portal_proposal(text,uuid,text,text,text,boolean)','EXECUTE'),
    'anonymous prospects can only use the scoped token-validated prospect RPCs'
);
select extensions.ok(
    has_function_privilege('authenticated','public.admin_issue_swayphics_lead_portal(uuid)','EXECUTE')
    and not has_function_privilege('anon','public.admin_issue_swayphics_lead_portal(uuid)','EXECUTE')
    and has_function_privilege('authenticated','public.admin_revoke_swayphics_lead_portal(uuid)','EXECUTE')
    and not has_function_privilege('anon','public.admin_revoke_swayphics_lead_portal(uuid)','EXECUTE'),
    'only authenticated administrators can issue and revoke prospect portal access'
);
select extensions.ok(
    (select prosecdef and proconfig @> array['search_path=""']
       from pg_proc where oid='public.get_swayphics_lead_portal(text)'::regprocedure),
    'prospect data RPC is SECURITY DEFINER with an empty search_path'
);
select extensions.ok(
    (select prosecdef and proconfig @> array['search_path=""']
       from pg_proc where oid='public.save_swayphics_lead_onboarding(text,jsonb,boolean)'::regprocedure),
    'prospect onboarding RPC is SECURITY DEFINER with an empty search_path'
);
select extensions.ok(
    (select prosecdef and proconfig @> array['search_path=""']
       from pg_proc where oid='public.respond_swayphics_lead_portal_proposal(text,uuid,text,text,text,boolean)'::regprocedure),
    'prospect proposal decision RPC is SECURITY DEFINER with an empty search_path'
);

insert into public.leads (
    id, business_name, contact_name, email, status, service_interest
) values (
    'a1111111-1111-4111-8111-111111111101',
    'Prospect Portal Test Business',
    'Prospect Contact',
    'prospect-test@example.com',
    'contacted',
    'Google Business Profile'
);
insert into public.clients (id,business_name,contact_name,email,status,source_lead_id)
values (
    'a1111111-1111-4111-8111-111111111102',
    'Prospect Portal Test Business',
    'Prospect Contact',
    'prospect-test@example.com',
    'active',
    'a1111111-1111-4111-8111-111111111101'
);
insert into public.swayphics_lead_portal_tokens (
    id,lead_id,token_hash,active,expires_at
) values (
    'a1111111-1111-4111-8111-111111111103',
    'a1111111-1111-4111-8111-111111111101',
    repeat('a',64),
    true,
    now() + interval '30 days'
);
insert into public.swayphics_lead_portal_onboarding (
    lead_id,data,status,submitted_at
) values (
    'a1111111-1111-4111-8111-111111111101',
    jsonb_build_object(
        'business_name','Prospect Portal Test Business',
        'contact_name','Prospect Contact',
        'email','prospect-test@example.com',
        'phone','0710000000',
        'address','Pretoria, Gauteng, South Africa',
        'services','[]'::jsonb,
        'service_context',jsonb_build_object(
            'version',1,
            'selected_services',jsonb_build_array('google_business_profile','graphic_design'),
            'answers',jsonb_build_object(
                'google_business_profile',jsonb_build_object(
                    'profile_status','Need a new profile',
                    'primary_goal','Generate more quotation enquiries',
                    'service_areas','Pretoria and surrounding areas'
                )
            )
        )
    ),
    'submitted',
    now()
);

update public.leads
   set converted_client_id = 'a1111111-1111-4111-8111-111111111102',
       status = 'won'
 where id = 'a1111111-1111-4111-8111-111111111101';

select extensions.ok(
    exists (
        select 1
          from public.client_onboarding
         where client_id = 'a1111111-1111-4111-8111-111111111102'
           and business_name = 'Prospect Portal Test Business'
    ),
    'prospect onboarding is transferred to the newly converted client record'
);
select extensions.ok(
    (select service_context->'selected_services' =
            '["google_business_profile","graphic_design"]'::jsonb
       from public.client_onboarding
      where client_id = 'a1111111-1111-4111-8111-111111111102'),
    'selected services are preserved exactly during lead-to-client transfer'
);
select extensions.ok(
    (select status = 'submitted' and submitted_at is not null
       from public.client_onboarding
      where client_id = 'a1111111-1111-4111-8111-111111111102'),
    'submitted status and timestamp are retained during transfer'
);
select extensions.ok(
    not (select active from public.swayphics_lead_portal_tokens
          where id = 'a1111111-1111-4111-8111-111111111103'),
    'prospect portal tokens are automatically deactivated after conversion'
);
select extensions.ok(
    (select converted_client_id = 'a1111111-1111-4111-8111-111111111102'
       from public.leads
      where id = 'a1111111-1111-4111-8111-111111111101'),
    'the original lead remains the conversion source record'
);
select extensions.ok(
    (select data->'service_context'->'answers'->'google_business_profile'->>'primary_goal' =
            'Generate more quotation enquiries'
       from public.swayphics_lead_portal_onboarding
      where lead_id = 'a1111111-1111-4111-8111-111111111101'),
    'the original prospect onboarding record remains auditable after transfer'
);

select * from extensions.finish();
rollback;
