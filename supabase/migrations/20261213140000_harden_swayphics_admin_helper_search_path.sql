-- Pin the SECURITY DEFINER administrator allowlist helpers to an empty
-- search_path and preserve the AAL2 gate introduced by the admin MFA work.
-- A password-only (AAL1) session remains authenticated but is not privileged.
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
              from public.admin_users au
             where au.user_id = auth.uid()
               and au.active is true
        ),
        false
    );
$function$;

revoke all on function public.is_swayphics_admin() from public, anon;
grant execute on function public.is_swayphics_admin() to authenticated;

comment on function public.is_swayphics_admin() is
    'Returns true only for an active AAL2 administrator allowlist member; SECURITY DEFINER uses an empty search_path.';

-- Apply the same AAL2 and search_path requirements to the owner predicate.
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

revoke all on function public.is_swayphics_owner() from public, anon;
grant execute on function public.is_swayphics_owner() to authenticated;

comment on function public.is_swayphics_owner() is
    'Returns true only for an active AAL2 owner in admin_users; SECURITY DEFINER uses an empty search_path.';
