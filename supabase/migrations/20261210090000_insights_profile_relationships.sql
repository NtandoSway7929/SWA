-- Correct the author relationship used by PostgREST profile embeds.
-- Each community author must resolve to their public Insights profile.
begin;

alter table public.insights_article_reviews
  drop constraint if exists insights_article_reviews_author_id_fkey;
alter table public.insights_article_reviews
  add constraint insights_article_reviews_author_id_fkey
  foreign key (author_id) references public.insights_profiles(user_id) on delete cascade;

alter table public.insights_comments
  drop constraint if exists insights_comments_author_id_fkey;
alter table public.insights_comments
  add constraint insights_comments_author_id_fkey
  foreign key (author_id) references public.insights_profiles(user_id) on delete cascade;

notify pgrst, 'reload schema';
commit;
