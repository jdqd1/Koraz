create table public.study_flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.auth_users(id) on delete cascade,
  source_id uuid references public.content_items(id) on delete cascade,
  source_card_id uuid,
  deck text,
  front text,
  back text,
  box smallint not null default 0 check (box between 0 and 5),
  revision integer not null default 1 check (revision > 0),
  version integer not null default 1 check (version > 0),
  due_at timestamptz not null default now(),
  unique (user_id, source_id, source_card_id),
  constraint study_flashcard_origin check (
    (source_id is null and source_card_id is null
      and deck is not null and char_length(trim(deck)) between 1 and 100
      and front is not null and char_length(trim(front)) between 1 and 2000
      and back is not null and char_length(trim(back)) between 1 and 4000)
    or (source_id is not null and source_card_id is not null and deck is null and front is null and back is null)
  )
);
create index study_flashcards_due on public.study_flashcards(user_id, due_at, id);
create index study_flashcards_source on public.study_flashcards(source_id) where source_id is not null;
revoke all on public.study_flashcards from public;
do $$
begin
  if exists (select from pg_roles where rolname='anon') then
    revoke all on public.study_flashcards from anon;
  end if;
  if exists (select from pg_roles where rolname='authenticated') then
    revoke all on public.study_flashcards from authenticated;
  end if;
  if exists (select from pg_roles where rolname='cediah_runtime') then
    grant select, insert, update, delete on public.study_flashcards to cediah_runtime;
  end if;
end $$;
