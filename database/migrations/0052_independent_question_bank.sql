drop trigger bank_on_subject on public.content_subjects;
drop function private.bank_on_subject();
drop trigger bank_on_guide on public.content_items;
drop function private.bank_on_guide();
drop function private.bank_import(public.content_items);

-- Only access restrictions still apply to copies made before this migration.
create function private.bank_legacy_access() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  update public.bank_items set source_paid=new.requires_subscription,
    source_hidden=source_pending or new.status<>'published' or new.catalog_visibility<>'catalog'
  where source_guide=new.id;
  return new;
end $$;
revoke all on function private.bank_legacy_access() from public;
create trigger bank_legacy_access after update of status,catalog_visibility,requires_subscription
on public.content_items for each row when (new.kind='guide' and
  (old.status,old.catalog_visibility,old.requires_subscription) is distinct from
  (new.status,new.catalog_visibility,new.requires_subscription))
execute function private.bank_legacy_access();

-- Freeze old subject names without changing revision keys used by exams and marks.
alter table public.bank_items disable trigger bank_version;
update public.bank_items b set source_subjects=array[s.name],subject_id=null,
  topic=coalesce(nullif(b.topic,''),'Sin tema')
from public.subjects s where s.id=b.subject_id;
alter table public.bank_items enable trigger bank_version;
alter table public.bank_items add constraint bank_local_subjects check(subject_id is null);

-- Remove unused subject seeds from 0051, keeping folders with topics or questions.
delete from public.bank_folders f where f.topic=''
  and exists(select from public.subjects s where s.name=f.subject)
  and not exists(select from public.bank_folders t where t.subject=f.subject and t.topic<>'')
  and not exists(select from public.bank_locations l where l.subject=f.subject);
