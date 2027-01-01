create table public.study_decks (
  user_id uuid not null references public.auth_users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  primary key (user_id, name)
);

insert into public.study_decks (user_id, name)
select distinct user_id, deck from public.study_flashcards
where source_id is null and enrollment_id is null;

-- Personal cards can also be created from exam results.
create function public.register_study_deck() returns trigger language plpgsql as $$
begin
  insert into public.study_decks (user_id, name) values (new.user_id, new.deck)
  on conflict do nothing;
  return new;
end $$;

create trigger register_study_deck after insert or update of deck on public.study_flashcards
for each row when (new.source_id is null and new.enrollment_id is null)
execute function public.register_study_deck();

revoke all on public.study_decks from public;
do $$
begin
  if exists (select from pg_roles where rolname='anon') then
    revoke all on public.study_decks from anon;
  end if;
  if exists (select from pg_roles where rolname='authenticated') then
    revoke all on public.study_decks from authenticated;
  end if;
  if exists (select from pg_roles where rolname='cediah_runtime') then
    grant select, insert, update, delete on public.study_decks to cediah_runtime;
  end if;
end $$;
