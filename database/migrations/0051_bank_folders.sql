-- Bank-only labels. Keep an empty topic row for each explicitly created subject.
create table public.bank_folders (
  subject text not null, topic text not null,
  primary key(subject,topic)
);
insert into public.bank_folders select name,'' from public.subjects;
alter table public.bank_items add column removed boolean not null default false,
  add constraint removed_is_archived check (not removed or archived);

create view public.bank_locations with (security_invoker=true) as
select b.id,sub.name as subject,t.name as topic
from public.bank_items b left join public.subjects s on s.id=b.subject_id
cross join lateral unnest(case when s.id is not null then array[s.name]
  when cardinality(b.source_subjects)>0 then b.source_subjects else array['Sin materia'] end) sub(name)
cross join lateral unnest(case when cardinality(b.source_topics)>0 then b.source_topics
  else array[coalesce(nullif(b.topic,''),'Sin tema')] end) t(name)
where not b.removed;

insert into public.bank_folders
select distinct subject,topic from public.bank_locations
union select distinct subject,'' from public.bank_locations on conflict do nothing;
do $$ begin
 if exists(select from pg_roles where rolname='cediah_runtime') then
   grant select,insert,update,delete on public.bank_folders to cediah_runtime;
   grant select on public.bank_locations to cediah_runtime;
 end if;
end $$;

-- A personal card remains editable and keeps its schedule across repeated exams.
alter table public.study_flashcards add column bank_item_id uuid;
create unique index study_bank_card on public.study_flashcards(user_id,bank_item_id)
  where bank_item_id is not null;
