-- Require a verified second factor for every privileged Swayphics admin
-- authorization path that delegates to these shared helpers.
-- Password-only (AAL1) sessions remain authenticated but are not privileged.

create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
    select coalesce(
        auth.uid() is not null
        and (auth.jwt() ->> 'aal') = 'aal2'
        and exists (
            select 1
            from public.admin_users
            where user_id = auth.uid()
              and active = true
        ),
        false
    );
$function$;

create or replace function public.is_swayphics_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
    select coalesce(
        auth.uid() is not null
        and (auth.jwt() ->> 'aal') = 'aal2'
        and exists (
            select 1
            from public.admin_users au
            where au.user_id = auth.uid()
              and au.active is true
              and au.role = 'owner'
        ),
        false
    );
$function$;

-- This privileged RPC also checked admin_users.active directly instead of
-- delegating to the shared administrator authorization helper.
create or replace function public.generate_admin_due_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Swayphics admin access required.'
            using errcode = '42501';
    end if;

    return innerme_private.generate_admin_due_notifications_internal();
end;
$function$;

-- These five InnerMe policies previously queried admin_users directly and
-- therefore bypassed the shared helpers. Route them through the AAL2 gate.
drop policy if exists "Swayphics admins can manage InnerMe agents"
    on public.innerme_agents;
create policy "Swayphics admins can manage InnerMe agents"
    on public.innerme_agents
    for all
    to authenticated
    using (public.is_swayphics_admin())
    with check (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can manage InnerMe decisions"
    on public.innerme_decisions;
create policy "Swayphics admins can manage InnerMe decisions"
    on public.innerme_decisions
    for all
    to authenticated
    using (public.is_swayphics_admin())
    with check (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can manage InnerMe insights"
    on public.innerme_insights;
create policy "Swayphics admins can manage InnerMe insights"
    on public.innerme_insights
    for all
    to authenticated
    using (public.is_swayphics_admin())
    with check (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can manage InnerMe playbooks"
    on public.innerme_playbooks;
create policy "Swayphics admins can manage InnerMe playbooks"
    on public.innerme_playbooks
    for all
    to authenticated
    using (public.is_swayphics_admin())
    with check (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can manage InnerMe preferences"
    on public.innerme_preferences;
create policy "Swayphics admins can manage InnerMe preferences"
    on public.innerme_preferences
    for all
    to authenticated
    using (public.is_swayphics_admin())
    with check (public.is_swayphics_admin());
