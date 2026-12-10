-- Allow authenticated readers to create only their own public Insights profile.
drop policy if exists "Members create their own Insights profile" on public.insights_profiles;
create policy "Members create their own Insights profile"
  on public.insights_profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

-- The RLS policy above is not sufficient by itself; Postgres also requires
-- an explicit table privilege for authenticated profile creation.
grant insert on table public.insights_profiles to authenticated;
