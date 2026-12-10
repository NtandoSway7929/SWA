-- Swayphics Insights community: member profiles, article reviews, threaded comments, likes and reports.
begin;

create table if not exists public.insights_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.insights_article_reviews (
  id uuid primary key default gen_random_uuid(),
  article_slug text not null check (article_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(article_slug) <= 100),
  author_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  title text check (title is null or char_length(btrim(title)) between 1 and 100),
  body text not null check (char_length(btrim(body)) between 10 and 1600),
  status text not null default 'published' check (status in ('published','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint insights_article_reviews_one_per_member unique (article_slug, author_id)
);

create table if not exists public.insights_comments (
  id uuid primary key default gen_random_uuid(),
  article_slug text not null check (article_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(article_slug) <= 100),
  parent_id uuid references public.insights_comments(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  status text not null default 'published' check (status in ('published','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.insights_comment_likes (
  comment_id uuid not null references public.insights_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.insights_comment_reports (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.insights_comments(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam','harassment','hate','misinformation','personal_information','other')),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint insights_comment_reports_one_per_member unique (comment_id, reporter_id)
);

create index if not exists insights_comments_article_created_idx
  on public.insights_comments (article_slug, created_at desc) where status = 'published';
create index if not exists insights_comments_parent_idx on public.insights_comments (parent_id, created_at);
create index if not exists insights_reviews_article_created_idx
  on public.insights_article_reviews (article_slug, created_at desc) where status = 'published';
create index if not exists insights_comment_reports_status_idx
  on public.insights_comment_reports (status, created_at desc);

create or replace function public.set_insights_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.create_insights_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text;
begin
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 40 then
    v_name := split_part(coalesce(new.email, 'member'), '@', 1);
  end if;
  insert into public.insights_profiles (user_id, display_name)
  values (new.id, left(v_name, 40))
  on conflict (user_id) do nothing;
  return new;
end;
$function$;

drop trigger if exists on_auth_user_created_insights_profile on auth.users;
create trigger on_auth_user_created_insights_profile
  after insert on auth.users
  for each row execute function public.create_insights_profile_for_new_user();

create or replace function public.validate_insights_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_parent public.insights_comments%rowtype;
  v_recent_count integer;
begin
  new.body := btrim(new.body);
  if char_length(new.body) not between 1 and 2000 then
    raise exception 'Comments must contain between 1 and 2,000 characters.';
  end if;

  if tg_op = 'INSERT' then
    if auth.uid() is null or new.author_id is distinct from auth.uid() then
      raise exception 'A signed-in member must post as themselves.';
    end if;

    select count(*) into v_recent_count
      from public.insights_comments c
     where c.author_id = new.author_id
       and c.created_at > now() - interval '10 minutes';
    if v_recent_count >= 6 then
      raise exception 'You have posted several comments recently. Please wait before posting again.';
    end if;
  end if;

  if new.parent_id is not null then
    select * into v_parent
      from public.insights_comments c
     where c.id = new.parent_id;
    if not found
       or v_parent.article_slug is distinct from new.article_slug
       or v_parent.parent_id is not null
       or v_parent.status <> 'published' then
      raise exception 'Replies must belong to a published top-level comment on this article.';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists insights_comments_validate on public.insights_comments;
create trigger insights_comments_validate
  before insert or update of body, parent_id, article_slug on public.insights_comments
  for each row execute function public.validate_insights_comment();

drop trigger if exists insights_profiles_updated_at on public.insights_profiles;
create trigger insights_profiles_updated_at before update on public.insights_profiles
  for each row execute function public.set_insights_updated_at();
drop trigger if exists insights_reviews_updated_at on public.insights_article_reviews;
create trigger insights_reviews_updated_at before update on public.insights_article_reviews
  for each row execute function public.set_insights_updated_at();
drop trigger if exists insights_comments_updated_at on public.insights_comments;
create trigger insights_comments_updated_at before update on public.insights_comments
  for each row execute function public.set_insights_updated_at();

alter table public.insights_profiles enable row level security;
alter table public.insights_article_reviews enable row level security;
alter table public.insights_comments enable row level security;
alter table public.insights_comment_likes enable row level security;
alter table public.insights_comment_reports enable row level security;

drop policy if exists "Insights profiles are publicly readable" on public.insights_profiles;
create policy "Insights profiles are publicly readable" on public.insights_profiles
  for select to anon, authenticated using (true);
drop policy if exists "Members update their own Insights profile" on public.insights_profiles;
create policy "Members update their own Insights profile" on public.insights_profiles
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Published Insights reviews are readable" on public.insights_article_reviews;
create policy "Published Insights reviews are readable" on public.insights_article_reviews
  for select to anon, authenticated
  using (status = 'published' or (select public.is_swayphics_admin()));
drop policy if exists "Members create their own Insights reviews" on public.insights_article_reviews;
create policy "Members create their own Insights reviews" on public.insights_article_reviews
  for insert to authenticated
  with check ((select auth.uid()) = author_id and status = 'published');
drop policy if exists "Members update their own Insights reviews" on public.insights_article_reviews;
create policy "Members update their own Insights reviews" on public.insights_article_reviews
  for update to authenticated
  using ((select auth.uid()) = author_id or (select public.is_swayphics_admin()))
  with check ((select auth.uid()) = author_id or (select public.is_swayphics_admin()));
drop policy if exists "Members delete their own Insights reviews" on public.insights_article_reviews;
create policy "Members delete their own Insights reviews" on public.insights_article_reviews
  for delete to authenticated using ((select auth.uid()) = author_id or (select public.is_swayphics_admin()));

drop policy if exists "Published Insights comments are readable" on public.insights_comments;
create policy "Published Insights comments are readable" on public.insights_comments
  for select to anon, authenticated
  using (status = 'published' or (select public.is_swayphics_admin()));
drop policy if exists "Members create their own Insights comments" on public.insights_comments;
create policy "Members create their own Insights comments" on public.insights_comments
  for insert to authenticated
  with check ((select auth.uid()) = author_id and status = 'published');
drop policy if exists "Members update their own Insights comments" on public.insights_comments;
create policy "Members update their own Insights comments" on public.insights_comments
  for update to authenticated
  using ((select auth.uid()) = author_id or (select public.is_swayphics_admin()))
  with check (((select auth.uid()) = author_id and status = 'published') or (select public.is_swayphics_admin()));
drop policy if exists "Members delete their own Insights comments" on public.insights_comments;
create policy "Members delete their own Insights comments" on public.insights_comments
  for delete to authenticated using ((select auth.uid()) = author_id or (select public.is_swayphics_admin()));

drop policy if exists "Comment likes are publicly readable" on public.insights_comment_likes;
create policy "Comment likes are publicly readable" on public.insights_comment_likes
  for select to anon, authenticated using (true);
drop policy if exists "Members like comments once" on public.insights_comment_likes;
create policy "Members like other published comments once" on public.insights_comment_likes
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.insights_comments c
      where c.id = comment_id
        and c.author_id <> (select auth.uid())
        and c.status = 'published'
    )
  );
drop policy if exists "Members remove their own comment likes" on public.insights_comment_likes;
create policy "Members remove their own comment likes" on public.insights_comment_likes
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Members report comments" on public.insights_comment_reports;
create policy "Members report comments" on public.insights_comment_reports
  for insert to authenticated
  with check ((select auth.uid()) = reporter_id);
drop policy if exists "Admins review comment reports" on public.insights_comment_reports;
create policy "Admins review comment reports" on public.insights_comment_reports
  for select to authenticated using ((select public.is_swayphics_admin()));
drop policy if exists "Admins update comment reports" on public.insights_comment_reports;
create policy "Admins update comment reports" on public.insights_comment_reports
  for update to authenticated
  using ((select public.is_swayphics_admin()))
  with check ((select public.is_swayphics_admin()));

grant select on public.insights_profiles, public.insights_article_reviews,
  public.insights_comments, public.insights_comment_likes to anon, authenticated;
grant update on public.insights_profiles to authenticated;
grant insert, update, delete on public.insights_article_reviews to authenticated;
grant insert, update, delete on public.insights_comments to authenticated;
grant insert, delete on public.insights_comment_likes to authenticated;
grant insert on public.insights_comment_reports to authenticated;
grant select, update on public.insights_comment_reports to authenticated;

revoke all on function public.create_insights_profile_for_new_user() from public, anon, authenticated;
revoke all on function public.validate_insights_comment() from public, anon, authenticated;
revoke all on function public.set_insights_updated_at() from public, anon, authenticated;

commit;
