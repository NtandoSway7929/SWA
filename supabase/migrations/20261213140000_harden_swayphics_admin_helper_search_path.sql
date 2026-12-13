-- Pin the SECURITY DEFINER administrator allowlist helper to an empty
-- search_path. Every referenced object is explicitly schema-qualified.
create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
    select exists (
        select 1
          from public.admin_users au
         where au.user_id = auth.uid()
           and au.active is true
    );
$function$;

revoke all on function public.is_swayphics_admin() from public, anon;
grant execute on function public.is_swayphics_admin() to authenticated;

comment on function public.is_swayphics_admin() is
    'Returns true only for an active admin_users allowlist member; SECURITY DEFINER uses an empty search_path.';

-- Apply the same hardening to the owner predicate; it is also SECURITY DEFINER.
create or replace function public.is_swayphics_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
    select exists (
        select 1
          from public.admin_users au
         where au.user_id = auth.uid()
           and au.active is true
           and au.role = 'owner'
    );
$function$;

revoke all on function public.is_swayphics_owner() from public, anon;
grant execute on function public.is_swayphics_owner() to authenticated;

comment on function public.is_swayphics_owner() is
    'Returns true only for an active owner in admin_users; SECURITY DEFINER uses an empty search_path.';
