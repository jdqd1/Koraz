begin read only;

select status, catalog_visibility, count(*) as items,
       count(*) filter (where nullif(content->>'externalUrl','') is not null) as external_links,
       count(*) filter (where content #> '{guide,document,content,0}' is not null
                           or content #> '{guide,sections,0}' is not null) as embedded_guides,
       count(*) filter (where content #> '{quiz,questions,0}' is not null) as quizzes,
       count(*) filter (where content #> '{keyPoints,0}' is not null) as key_points
from public.content_items where kind = 'video' group by status, catalog_visibility;

select a.kind, a.status, c.kind as owner_kind, count(*) as files, sum(a.size_bytes) as declared_bytes
from public.content_assets a join public.content_items c on c.id = a.content_item_id
where a.kind = 'video' or c.kind = 'video' group by a.kind, a.status, c.kind;

with videos as (select id from public.content_items where kind = 'video')
select
  (select count(*) from public.content_items where kind = 'guide' and nullif(content->>'linkedVideoId','') is not null) as linked_guides,
  (select count(*) from public.learning_resources where source_content_id in (select id from videos)) as resources,
  (select count(*) from public.learning_items where source_content_id in (select id from videos)) as learning_items,
  (select count(*) from public.learning_step_options where projection = 'video' or source_content_id in (select id from videos)) as step_options,
  (select count(*) from public.learning_attempts where projection = 'video') as attempts,
  (select count(*) from public.lessons where kind = 'video') as lessons,
  (select count(*) from public.content_reactions) as reactions,
  (select count(*) from public.content_reaction_counts) as reaction_totals;

rollback;
