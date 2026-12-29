-- Keep the old API's standalone-only relation updatable during a rolling deployment.
alter table public.bank_questions rename to bank_items;
-- Origin identifiers deliberately survive removal of the guide. Archive keeps the import tombstone.
alter table public.bank_items
  add column source_guide uuid,
  add column source_question text,
  add column source_title text,
  add column source_paid boolean not null default false,
  add column source_pending boolean not null default false,
  add column source_hidden boolean not null default false,
  add column source_subjects text[] not null default '{}',
  add column source_topics text[] not null default '{}',
  add column updated_at timestamptz not null default now(),
  add column revision text not null default encode(sha256(uuid_send(gen_random_uuid())), 'hex'),
  add constraint bank_origin unique (source_guide,source_question),
  add constraint bank_revision unique(revision);

create view public.bank_questions with (security_invoker=true) as
  select id,subject_id,topic,question,image,archived,version from public.bank_items where source_guide is null
  with local check option;

create function private.bank_version() returns trigger language plpgsql as $$
begin
  if (new.question,new.image,new.subject_id,new.topic,new.source_topics,new.source_subjects)
     is distinct from (old.question,old.image,old.subject_id,old.topic,old.source_topics,old.source_subjects) then
    new.revision := encode(sha256(uuid_send(gen_random_uuid())), 'hex');
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger bank_version before update on public.bank_items for each row execute function private.bank_version();

create function private.bank_import(g public.content_items) returns void
language plpgsql set search_path=pg_catalog,public as $$
declare
  topics text[];
  names text[];
begin
  if g.kind <> 'guide' then return; end if;
  select array_agg(distinct s.name order by s.name) into names from public.content_subjects c
    join public.subjects s on s.id=c.subject_id where c.content_item_id=g.id;
  select array_agg(distinct btrim(t)) into topics from jsonb_array_elements_text(
    case when jsonb_typeof(g.content->'regions')='array' then g.content->'regions' else '[]'::jsonb end
  ) t where btrim(t)<>'';
  topics := coalesce(topics,array[coalesce(nullif(btrim(g.topic),''),'Sin tema')]);
  insert into public.bank_items(source_guide,source_question,source_title,source_paid,source_pending,source_hidden,
    source_subjects,source_topics,topic,question,image,archived)
  select distinct on (origin) g.id,origin,
    g.title,g.requires_subscription,g.status<>'published',g.status<>'published' or g.catalog_visibility<>'catalog',
    coalesce(names,'{}'),topics,topics[1],q,
    case when src ~ '^/api/guide-images/[a-f0-9-]{36}$' then src end,
    not (length(coalesce(btrim(q->>'prompt'),'')) between 1 and 2000
      and length(coalesce(q->>'explanation',''))<=4000
      and not exists (select from unnest(array[q->>'prompt',q->>'explanation']) field
        where regexp_replace(btrim(field),'[[:space:]]+',' ','g') ~* '^(dasdasd|(texto|pregunta|enunciado|explicación|respuesta) de prueba)[.!]?$') and jsonb_typeof(q->'options')='array'
      and coalesce(q->>'correctOptionIndex','') ~ '^[0-7]$' and
      (select count(*) between 2 and 8 and count(*)=count(distinct regexp_replace(normalize(btrim(opt),NFC),'[[:space:]]+',' ','g'))
        and bool_and(length(coalesce(btrim(opt),'')) between 1 and 500) and max(ord)>case when q->>'correctOptionIndex' ~ '^[0-7]$' then (q->>'correctOptionIndex')::int else 99 end
        from jsonb_array_elements_text(case when jsonb_typeof(q->'options')='array' then q->'options' else '[]'::jsonb end)
          with ordinality as opts(opt,ord)))
  from jsonb_array_elements(case when jsonb_typeof(g.content#>'{quiz,questions}')='array'
      then g.content#>'{quiz,questions}' else '[]'::jsonb end) with ordinality as questions(q,position)
  cross join lateral (select coalesce(nullif(q->>'id',''),encode(sha256(convert_to(q::text,'UTF8')),'hex')) as origin) provenance
  cross join lateral (select coalesce(q#>>'{image,src}',q->>'image',q->>'imageSrc') as src) img
  where jsonb_typeof(q)='object'
  order by origin,position
  on conflict(source_guide,source_question) do update set
    source_pending=false, source_hidden=excluded.source_hidden,
    question=case when bank_items.version=1 then excluded.question else bank_items.question end,
    image=case when bank_items.version=1 then excluded.image else bank_items.image end,
    archived=case when bank_items.version=1 then excluded.archived else bank_items.archived end,
    version=bank_items.version+1
  where bank_items.source_pending and not excluded.source_pending;
end $$;

-- Restricted publications must never become free through a copy.
create function private.bank_on_guide() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if new.kind='guide' then
    if tg_op='UPDATE' then
      update public.bank_items set source_paid=new.requires_subscription,
        source_hidden=source_pending or new.status<>'published' or new.catalog_visibility<>'catalog'
      where source_guide=new.id and (source_paid,source_hidden) is distinct from
        (new.requires_subscription,source_pending or new.status<>'published' or new.catalog_visibility<>'catalog');
    end if;
    perform private.bank_import(new);
  end if;
  return new;
end $$;
create trigger bank_on_guide after insert or update of content,status,catalog_visibility,requires_subscription
on public.content_items for each row execute function private.bank_on_guide();

-- The publication workflow can insert subject links after the item itself.
create function private.bank_on_subject() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  update public.bank_items set source_subjects=(
    select array_agg(distinct s.name order by s.name) from public.content_subjects c
    join public.subjects s on s.id=c.subject_id where c.content_item_id=new.content_item_id)
  where source_guide=new.content_item_id and version=1 and (updated_at=now() or cardinality(source_subjects)=0);
  return new;
end $$;
create trigger bank_on_subject after insert on public.content_subjects for each row execute function private.bank_on_subject();
revoke all on function private.bank_import(public.content_items),private.bank_on_guide(),private.bank_on_subject() from public;
select private.bank_import(g) from public.content_items g where g.kind='guide';

-- Preserve 0047 marks and progress for unchanged items. Reproduce JSON.stringify
-- for the flat question schema (pg JSONB order for standalone, contract order for guides).
with originals as (
  select b.id,b.source_guide,coalesce(b.source_guide,b.id) as owner_id,
    case when b.source_guide is null then b.question else '{"explanation":""}'::jsonb || b.question end as q,
    case when b.source_guide is null then coalesce(to_json(b.image)::text,'null')
      else coalesce((b.question->'id')::text,(idx-1)::text) end as extra
  from public.bank_items b left join public.content_items g on g.id=b.source_guide
  left join lateral (select ord as idx from jsonb_array_elements(
    case when jsonb_typeof(g.content#>'{quiz,questions}')='array' then g.content#>'{quiz,questions}' else '[]'::jsonb end)
    with ordinality x(val,ord) where val=b.question limit 1) pos on not (b.question ? 'id')
), serialized as (
  select o.*,(
    select '{'||string_agg(to_json(k)::text||':'||
      case when jsonb_typeof(v)='array' then '['||coalesce((select string_agg(x::text,',' order by n)
        from jsonb_array_elements(v) with ordinality a(x,n)),'')||']' else v::text end,
      ',' order by case when source_guide is null then ord else array_position(fields,k) end)||'}'
    from jsonb_each(q) with ordinality as f(k,v,ord)
    cross join (select array['id','memoryVersion','optionIds','correctOptionIndex','explanation','options','prompt'] fields) names
    where source_guide is null or k=any(fields)
  ) as body from originals o
)
update public.bank_items b set revision=encode(sha256(convert_to('['||to_json(owner_id)::text||','||
  case when s.source_guide is null then body||','||extra else extra||','||body end||']','UTF8')),'hex')
from serialized s where b.id=s.id and body is not null and extra is not null;

create index bank_recent on public.bank_items(updated_at desc,id);
create index bank_by_subject on public.bank_items(subject_id,topic);
create index bank_images on public.bank_items(image) where image is not null;
create index bank_search on public.bank_items using gin(to_tsvector('simple',public.cediah_search_normalize(
  coalesce(question->>'prompt','') || ' ' || topic || ' ' || coalesce(source_title,''))));

alter table public.bank_sessions add column checked jsonb not null default '{}';
create table public.bank_progress (
  user_id uuid not null references public.auth_users on delete cascade,
  key text not null, last boolean not null, correct boolean not null, incorrect boolean not null,
  primary key(user_id,key)
);
insert into public.bank_progress
select user_id,key,(array_agg(value::boolean order by completed_at desc,id))[1],bool_or(value::boolean),bool_or(not value::boolean)
from public.question_bank_exams cross join lateral jsonb_each_text(outcomes)
group by user_id,key;

alter table public.question_bank_exams
  add column omitted integer not null default 0 check(omitted between 0 and answered-correct),
  add column question_keys text[],
  add column choices smallint[],
  add column cohort text;
create index bank_history_questions on public.question_bank_exams using gin(question_keys);
create index bank_history_by_owner on public.question_bank_exams(user_id,completed_at desc nulls last,id);
create table public.bank_revisions(
  key text primary key, question jsonb not null, image text, topics text[] not null, subjects text[] not null
);
create index bank_revision_images on public.bank_revisions(image) where image is not null;

-- One contribution per student and version (or identical exam set).
create table public.bank_votes(
  user_id uuid not null references public.auth_users on delete cascade,
  key text not null, score numeric not null check(score between 0 and 1),
  primary key(user_id,key)
);
create table public.bank_totals(
  key text primary key, participants integer not null check(participants>=0), points numeric not null
);
create function private.bank_adjust_totals() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' then
    insert into public.bank_totals as t values(new.key,1,new.score)
      on conflict(key) do update set participants=t.participants+1,points=t.points+excluded.points;
  else
    update public.bank_totals set participants=participants-1,points=points-old.score where key=old.key;
  end if;
  return null;
end $$;
create trigger bank_adjust_totals after insert or delete on public.bank_votes
for each row execute function private.bank_adjust_totals();
revoke all on function private.bank_adjust_totals() from public;
do $$
declare r text;
begin
  foreach r in array array['public','anon','authenticated'] loop
    if r='public' or exists(select from pg_roles where rolname=r) then
      execute format('revoke all on public.bank_questions,public.bank_progress,public.bank_revisions,public.bank_votes,public.bank_totals from %s',r);
    end if;
  end loop;
  if exists(select from pg_roles where rolname='cediah_runtime') then
    grant update(checked) on public.bank_sessions to cediah_runtime;
    grant select,insert,update on public.bank_progress,public.bank_questions to cediah_runtime;
    grant select,insert on public.bank_revisions,public.bank_votes to cediah_runtime;
    grant select on public.bank_totals to cediah_runtime;
  end if;
end $$;
