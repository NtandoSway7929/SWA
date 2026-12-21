-- Separate public published-content reads from authenticated admin reads.
-- Public visitors must not execute the SECURITY DEFINER admin-check function
-- merely to read published article discussions.

begin;

drop policy if exists "Published Insights reviews are readable"
  on public.insights_article_reviews;
create policy "Published Insights reviews are readable"
  on public.insights_article_reviews
  for select
  to anon, authenticated
  using (status = 'published');

drop policy if exists "Admins can read all Insights reviews"
  on public.insights_article_reviews;
create policy "Admins can read all Insights reviews"
  on public.insights_article_reviews
  for select
  to authenticated
  using ((select public.is_swayphics_admin()));

drop policy if exists "Published Insights comments are readable"
  on public.insights_comments;
create policy "Published Insights comments are readable"
  on public.insights_comments
  for select
  to anon, authenticated
  using (status = 'published');

drop policy if exists "Admins can read all Insights comments"
  on public.insights_comments;
create policy "Admins can read all Insights comments"
  on public.insights_comments
  for select
  to authenticated
  using ((select public.is_swayphics_admin()));

commit;
