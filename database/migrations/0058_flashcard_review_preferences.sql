create table public.flashcard_review_preferences (
  user_id uuid primary key references public.auth_users(id) on delete cascade,
  excluded text[] not null default '{}',
  version integer not null default 1 check (version > 0)
);

revoke all on public.flashcard_review_preferences from public;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.flashcard_review_preferences from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on public.flashcard_review_preferences from authenticated;
  end if;
  if exists (select from pg_roles where rolname = 'cediah_runtime') then
    grant select, insert, update on public.flashcard_review_preferences to cediah_runtime;
  end if;
end $$;
