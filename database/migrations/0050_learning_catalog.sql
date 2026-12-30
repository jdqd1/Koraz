-- Placement belongs to the path, independently of published versions and enrollments.
alter table public.subjects add column learning_position integer not null default 2147483647;
alter table public.content_subjects add column learning_position integer not null default 2147483647;
alter table public.learning_paths
  add column catalog_topic_id uuid,
  add column catalog_subject_id uuid,
  add column catalog_position integer not null default 2147483647,
  add constraint learning_catalog_location foreign key (catalog_topic_id, catalog_subject_id)
    references public.content_subjects(content_item_id, subject_id) match full on update cascade;
create index learning_catalog_order on public.learning_paths(catalog_subject_id,catalog_topic_id,catalog_position);
create index learning_topic_order on public.content_subjects(subject_id,learning_position,content_item_id);

-- Existing and imported paths inherit their academic topic until explicitly moved.
create view public.learning_catalog with (security_invoker=true) as
select p.id, t.id as topic_id, s.id as subject_id,
  jsonb_build_object('subjectId',s.id,'subject',coalesce(s.name,'Sin materia'),
    'topicId',t.id,'topic',t.title,'subjectOrder',coalesce(s.learning_position,2147483647),
    'topicOrder',coalesce(link.learning_position,2147483647),'position',p.catalog_position) as location
from public.learning_paths p
join public.content_items t on t.id=coalesce(p.catalog_topic_id,p.topic_content_id)
left join lateral (
  select cs.subject_id,cs.learning_position from public.content_subjects cs
  where cs.content_item_id=t.id and (p.catalog_subject_id is null or cs.subject_id=p.catalog_subject_id)
  order by cs.subject_id limit 1
) link on true
left join public.subjects s on s.id=link.subject_id;

revoke all on public.learning_catalog from public;
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then revoke all on public.learning_catalog from anon; end if;
  if exists(select 1 from pg_roles where rolname='authenticated') then revoke all on public.learning_catalog from authenticated; end if;
  if exists(select 1 from pg_roles where rolname='cediah_runtime') then
    grant select on public.learning_catalog to cediah_runtime;
    grant select(learning_position) on public.subjects, public.content_subjects to cediah_runtime;
    grant insert(name,slug), update(name,slug,learning_position), delete on public.subjects to cediah_runtime;
    grant insert(content_item_id,subject_id), update(subject_id,learning_position)
      on public.content_subjects to cediah_runtime;
    grant insert(kind,slug,title,summary,topic,content,status,author_user_id,published_by,published_at,requires_subscription),
      update(title,status,version,updated_at) on public.content_items to cediah_runtime;
    grant insert(actor_user_id,action,target_type,target_id,metadata) on public.audit_log to cediah_runtime;
  end if;
end $$;
