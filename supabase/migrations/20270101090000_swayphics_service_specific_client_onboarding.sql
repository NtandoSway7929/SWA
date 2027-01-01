-- Service-specific client onboarding; legacy website portal payloads remain compatible.
begin;
alter table public.client_onboarding add column if not exists service_context jsonb not null default '{"version":1,"selected_services":[],"answers":{}}'::jsonb;
alter table public.client_onboarding drop constraint if exists client_onboarding_service_context_object_check;
alter table public.client_onboarding add constraint client_onboarding_service_context_object_check check(jsonb_typeof(service_context)='object');
-- Existing onboarding records were created by the former website-only form.
-- Keep those records classified as website onboarding; new records retain an empty selection.
update public.client_onboarding
set service_context=jsonb_build_object('version',1,'selected_services',jsonb_build_array('website'),'answers','{}'::jsonb)
where service_context->'selected_services'='[]'::jsonb;

create or replace function public.save_client_onboarding(p_token text,p_data jsonb,p_submit boolean default false)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_token public.client_portal_tokens%rowtype; v_existing public.client_onboarding%rowtype; v_saved public.client_onboarding%rowtype;
 v_services jsonb:=coalesce(p_data->'services','[]'::jsonb); v_context jsonb; v_selected jsonb; v_answers jsonb; v_id text; v_legacy_payload boolean:=false;
 v_status text:=case when p_submit then 'submitted' else coalesce(p_data->>'status','draft') end;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' then return jsonb_build_object('ok',false,'error','The onboarding information is invalid.'); end if;
 if octet_length(p_data::text)>65536 then return jsonb_build_object('ok',false,'error','The onboarding information is too large.'); end if;
 select * into v_token from public.client_portal_tokens where token_hash=encode(extensions.digest(trim(coalesce(p_token,'')),'sha256'),'hex') and active=true and (expires_at is null or expires_at>now()) order by created_at desc limit 1 for update;
 if not found then return jsonb_build_object('ok',false,'error','This portal link is invalid or has expired.'); end if;
 if jsonb_typeof(v_services)<>'array' then return jsonb_build_object('ok',false,'error','Products and services must be provided as a list.'); end if;
 if jsonb_typeof(p_data->'service_context')='object' then v_context:=p_data->'service_context'; else v_legacy_payload:=true; v_context:=jsonb_build_object('version',1,'selected_services',jsonb_build_array('website'),'answers','{}'::jsonb); end if;
 v_selected:=coalesce(v_context->'selected_services','[]'::jsonb); v_answers:=coalesce(v_context->'answers','{}'::jsonb);
 if jsonb_typeof(v_selected)<>'array' or jsonb_typeof(v_answers)<>'object' then return jsonb_build_object('ok',false,'error','The selected services or their answers are invalid.'); end if;
 if exists(select 1 from jsonb_array_elements_text(v_selected) as s(service_id) where s.service_id not in ('google_business_profile','website','brand_identity','social_media','graphic_design','content_creation','digital_marketing','other')) then return jsonb_build_object('ok',false,'error','A selected service is not recognised. Please refresh the portal.'); end if;
 if p_submit then
  if length(trim(coalesce(p_data->>'business_name','')))<2 then return jsonb_build_object('ok',false,'error','Please provide the business name.'); end if;
  if jsonb_array_length(v_selected)<1 then return jsonb_build_object('ok',false,'error','Please select at least one service.'); end if;
  if not v_legacy_payload then
  for v_id in select jsonb_array_elements_text(v_selected) loop
   if v_id='google_business_profile' and (length(trim(coalesce(v_answers->v_id->>'profile_status','')))<2 or length(trim(coalesce(v_answers->v_id->>'primary_goal','')))<2 or length(trim(coalesce(v_answers->v_id->>'service_areas','')))<2) then return jsonb_build_object('ok',false,'error','Complete the Google Business Profile status, objective and service areas.'); end if;
   if v_id='website' and (length(trim(coalesce(v_answers->v_id->>'website_status','')))<2 or length(trim(coalesce(v_answers->v_id->>'website_goal','')))<2) then return jsonb_build_object('ok',false,'error','Complete the website status and primary objective.'); end if;
   if v_id='brand_identity' and (length(trim(coalesce(v_answers->v_id->>'brand_stage','')))<2 or length(trim(coalesce(v_answers->v_id->>'target_audience','')))<2 or length(trim(coalesce(v_answers->v_id->>'brand_outcome','')))<2) then return jsonb_build_object('ok',false,'error','Complete the brand stage, audience and desired brand outcome.'); end if;
   if v_id='social_media' and (length(trim(coalesce(v_answers->v_id->>'platforms','')))<2 or length(trim(coalesce(v_answers->v_id->>'social_goals','')))<2) then return jsonb_build_object('ok',false,'error','Complete the social platforms and objectives.'); end if;
   if v_id='graphic_design' and length(trim(coalesce(v_answers->v_id->>'design_requirements','')))<2 then return jsonb_build_object('ok',false,'error','Describe the graphic design requirements.'); end if;
   if v_id='content_creation' and length(trim(coalesce(v_answers->v_id->>'content_goal','')))<2 then return jsonb_build_object('ok',false,'error','Describe what the content should achieve.'); end if;
   if v_id='digital_marketing' and length(trim(coalesce(v_answers->v_id->>'campaign_goal','')))<2 then return jsonb_build_object('ok',false,'error','Describe the digital marketing objective.'); end if;
   if v_id='other' and length(trim(coalesce(v_answers->v_id->>'service_brief','')))<2 then return jsonb_build_object('ok',false,'error','Describe the service you need.'); end if;
  end loop;
  end if;
 end if;
 select * into v_existing from public.client_onboarding where client_id=v_token.client_id limit 1;
 insert into public.client_onboarding(client_id,project_id,business_name,contact_name,email,phone,address,operating_hours,social_links,services,daddy_deals_vouchers,daddy_deals_terms,voucher_redemption_process,booking_system,booking_process,booking_rules,booking_whatsapp,about_business,branding_notes,asset_notes,service_context,status,submitted_at)
 values(v_token.client_id,nullif(p_data->>'project_id','')::uuid,nullif(trim(p_data->>'business_name'),''),nullif(trim(p_data->>'contact_name'),''),nullif(trim(p_data->>'email'),''),nullif(trim(p_data->>'phone'),''),nullif(trim(p_data->>'address'),''),nullif(trim(p_data->>'operating_hours'),''),nullif(trim(p_data->>'social_links'),''),v_services,nullif(trim(p_data->>'daddy_deals_vouchers'),''),nullif(trim(p_data->>'daddy_deals_terms'),''),nullif(trim(p_data->>'voucher_redemption_process'),''),nullif(trim(p_data->>'booking_system'),''),nullif(trim(p_data->>'booking_process'),''),nullif(trim(p_data->>'booking_rules'),''),nullif(trim(p_data->>'booking_whatsapp'),''),nullif(trim(p_data->>'about_business'),''),nullif(trim(p_data->>'branding_notes'),''),nullif(trim(p_data->>'asset_notes'),''),v_context,v_status,case when p_submit then now() else v_existing.submitted_at end)
 on conflict(client_id) do update set project_id=excluded.project_id,business_name=excluded.business_name,contact_name=excluded.contact_name,email=excluded.email,phone=excluded.phone,address=excluded.address,operating_hours=excluded.operating_hours,social_links=excluded.social_links,services=excluded.services,daddy_deals_vouchers=excluded.daddy_deals_vouchers,daddy_deals_terms=excluded.daddy_deals_terms,voucher_redemption_process=excluded.voucher_redemption_process,booking_system=excluded.booking_system,booking_process=excluded.booking_process,booking_rules=excluded.booking_rules,booking_whatsapp=excluded.booking_whatsapp,about_business=excluded.about_business,branding_notes=excluded.branding_notes,asset_notes=excluded.asset_notes,service_context=excluded.service_context,status=excluded.status,submitted_at=excluded.submitted_at returning * into v_saved;
 update public.client_portal_tokens set last_used_at=now() where id=v_token.id;
 return jsonb_build_object('ok',true,'onboarding',to_jsonb(v_saved));
end;
$function$;
notify pgrst,'reload schema';
commit;
