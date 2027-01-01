-- Forward-only migration: align convert_business_assessment_to_lead with public.leads.contact_name
-- Production public.leads stores the primary contact in contact_name (not name).

create or replace function public.convert_business_assessment_to_lead(
    p_assessment_id uuid,
    p_action text,
    p_target_lead_id uuid default null,
    p_notes text default null,
    p_confirmed_match_ids uuid[] default null,
    p_allow_internal_promotion boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_assessment public.business_assessments%rowtype;
    v_enquiry public.website_enquiries%rowtype;
    v_lead_id uuid;
    v_lead_name text;
    v_business_name text;
    v_email text;
    v_phone text;
    v_notes text;
begin
    if not (select public.is_swayphics_admin()) then
        raise exception 'Administrator access is required.' using errcode = '42501';
    end if;

    if p_assessment_id is null or p_action is null or p_action not in ('create_new', 'link_existing') then
        raise exception 'Choose create_new or link_existing.' using errcode = '22023';
    end if;

    select *
      into v_assessment
      from public.business_assessments ba
     where ba.id = p_assessment_id
     for update;

    if not found then
        raise exception 'Business assessment not found.' using errcode = 'P0002';
    end if;

    if v_assessment.lead_id is not null then
        return v_assessment.lead_id;
    end if;

    select *
      into v_enquiry
      from public.website_enquiries we
     where we.assessment_id = v_assessment.id
     for update;

    if not found and not p_allow_internal_promotion then
        raise exception 'Only contact-requested assessments or explicitly qualified internal dossiers may be promoted to CRM leads.'
            using errcode = '22023';
    end if;

    if p_action = 'link_existing' then
        if p_target_lead_id is null then
            raise exception 'Select an existing lead to link.' using errcode = '22023';
        end if;

        select l.id
          into v_lead_id
          from public.leads l
         where l.id = p_target_lead_id
         for update;

        if not found then
            raise exception 'Selected lead does not exist.' using errcode = 'P0002';
        end if;
    else
        v_business_name := coalesce(
            nullif(btrim(v_assessment.business_name), ''),
            nullif(btrim(v_enquiry.business_name), ''),
            'Business Opportunity Assessment'
        );
        v_lead_name := coalesce(
            nullif(btrim(v_enquiry.name), ''),
            nullif(btrim(v_assessment.business_profile ->> 'contact_name'), ''),
            v_business_name
        );
        v_email := nullif(btrim(coalesce(v_enquiry.email, v_assessment.business_profile ->> 'contact_email', '')), '');
        v_phone := nullif(btrim(coalesce(v_enquiry.phone, v_assessment.business_profile ->> 'contact_phone', '')), '');
        v_notes := coalesce(nullif(btrim(p_notes), ''), 'Converted from Business Opportunity Finder dossier ' || v_assessment.id::text);

        insert into public.leads (
            contact_name,
            business_name,
            email,
            phone,
            source,
            status,
            notes,
            last_contacted_at
        ) values (
            v_lead_name,
            v_business_name,
            v_email,
            v_phone,
            'Business Opportunity Finder',
            'new',
            v_notes,
            null
        )
        returning id into v_lead_id;
    end if;

    update public.business_assessments
       set lead_id = v_lead_id,
           status = 'converted',
           qualification_status = 'converted',
           qualified_by = auth.uid(),
           qualified_at = coalesce(qualified_at, now()),
           updated_at = now()
     where id = v_assessment.id;

    if v_enquiry.id is not null then
        update public.website_enquiries
           set converted_lead_id = v_lead_id
         where id = v_enquiry.id
           and converted_lead_id is null;
    end if;

    return v_lead_id;
end;
$function$;

revoke all on function public.convert_business_assessment_to_lead(uuid, text, uuid, text, uuid[], boolean)
    from public, anon, authenticated;
grant execute on function public.convert_business_assessment_to_lead(uuid, text, uuid, text, uuid[], boolean)
    to authenticated;

notify pgrst, 'reload schema';
