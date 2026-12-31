-- Units group topics only. Existing placements remain unassigned.
create table public.bank_units (
  subject text not null, name text not null check (length(trim(name)) between 1 and 120),
  primary key(subject,name)
);
create unique index bank_unit_name on public.bank_units(subject,lower(name));
alter table public.bank_folders add column unit text,
  add check (topic<>'' or unit is null),
  add foreign key(subject,unit) references public.bank_units(subject,name) on update cascade;

create table public.learning_catalog_units (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  unique(subject_id,id)
);
create unique index learning_unit_name on public.learning_catalog_units(subject_id,lower(name));
alter table public.content_subjects add column catalog_unit_id uuid,
  add foreign key(subject_id,catalog_unit_id) references public.learning_catalog_units(subject_id,id);

do $$ begin
  if exists(select from pg_roles where rolname='cediah_runtime') then
    grant select,insert,update,delete on public.bank_units,public.learning_catalog_units to cediah_runtime;
  end if;
end $$;
