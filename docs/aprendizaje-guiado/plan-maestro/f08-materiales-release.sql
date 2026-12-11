begin;
set local lock_timeout = '5s';

do $release$
declare
  materials constant jsonb := $f08_values$__F08_JSON__$f08_values$::jsonb;
  station constant jsonb := materials->'station';
  station_id constant uuid := (station->>'id')::uuid;
  peritoneum_id constant uuid := '84f082c4-6e64-4748-9a37-b89b6987ea03';
  neck_id constant uuid := 'be0b42be-3d55-4cad-978e-9ff9acd7022f';
  peritoneum_base constant uuid := '665b6833-b180-4020-a206-75d251470c37';
  peritoneum_draft constant uuid := 'e0b6f964-41db-4a04-97bf-bf8a2d7bfc2b';
  abdominal_base constant uuid := '5f6942d3-3657-4406-9b85-c23c092fccca';
  publisher uuid;
  v1_path public.learning_paths%rowtype;
  v2_path public.learning_paths%rowtype;
  v2_definition jsonb;
  v1_revision uuid;
  v2_revision uuid;
  source_unit public.learning_path_units%rowtype;
  source_step public.learning_path_steps%rowtype;
  content_row public.content_items%rowtype;
  target_unit_id uuid;
  target_step_id uuid;
  target_resource_id uuid;
  target_resource_revision uuid;
  selected_ids jsonb;
  objective_ids jsonb;
  mappings jsonb;
  replacement jsonb;
  bank jsonb;
  snapshot jsonb;
  item jsonb;
  material_source uuid;
  projection_name text;
  release_config text := 'F08 · corrección de los materiales de anatomía';
begin
  perform pg_advisory_xact_lock(hashtext('koraz-f08-materiales'));
  select user_id into strict publisher from public.user_roles where role = 'administrator';
  select * into strict v1_path from public.learning_paths where slug = 'peritoneoslug' for update;
  select * into strict v2_path from public.learning_paths where slug = 'vascularizacion-abdomen' for update;

  -- A previously applied release is safe to rerun. Mixed state requires inspection.
  if exists (select 1 from public.learning_path_versions where id = v1_path.published_version_id and release_notes = release_config)
    and exists (select 1 from public.learning_path_versions where id = v2_path.published_version_id and release_notes = release_config) then
    return;
  end if;
  if v1_path.published_version_id is distinct from peritoneum_base or v2_path.published_version_id is distinct from abdominal_base
      or v1_path.archived_at is not null or v2_path.archived_at is not null then
    raise exception 'The published paths changed after review';
  end if;

  perform 1 from public.learning_path_versions where id = peritoneum_draft and path_id = v1_path.id
    and version_number = 4 and status = 'draft' and edit_version = 8 for update;
  if not found then raise exception 'The held Peritoneo draft changed after review'; end if;
  if (select max(version_number) from public.learning_path_versions where path_id = v1_path.id) <> 4
      or (select max(version_number) from public.learning_path_versions where path_id = v2_path.id) <> 2 then
    raise exception 'There is a more recent route revision';
  end if;

  select definition_v2_json into strict v2_definition from public.learning_path_versions where id = abdominal_base for update;
  if v2_definition->>'revision' is distinct from '3' or v2_definition->>'packageKey' is distinct from 'vascularizacion-abdomen'
      or v2_definition#>>'{activities,13,key}' is distinct from 'cava-r1'
      or v2_definition#>'{activities,13,payload,acceptedAnswers}' is distinct from materials->'previousAliases' then
    raise exception 'The published abdominal package changed after review';
  end if;
  v2_definition := jsonb_set(jsonb_set(v2_definition, '{activities,13,payload,acceptedAnswers}', materials->'aliases'), '{revision}', '4');

  for bank in select value from jsonb_array_elements(materials->'banks') loop
    select * into strict content_row from public.content_items where slug = bank->>'slug' for update;
    if content_row.status <> 'published'
        or (content_row.id, content_row.version) not in ((peritoneum_id, 33), (neck_id, 24))
        or (select jsonb_agg(q->'id' order by q->>'id') from jsonb_array_elements(content_row.content#>'{quiz,questions}') as q)
          is distinct from (select jsonb_agg(q order by q) from jsonb_array_elements(bank->'oldIds') as q) then
      raise exception 'Question bank % changed after review', bank->>'slug';
    end if;
    update public.content_items set content = jsonb_set(content, '{quiz,questions}', bank->'questions'), version = version + 1
      where id = content_row.id;
    insert into public.audit_log(action, target_type, target_id, metadata)
      values ('content_updated', 'content', content_row.id, jsonb_build_object('release', release_config, 'case', 'T02'));
  end loop;

  insert into public.content_items(id,kind,slug,title,summary,topic,content,author_user_id,status,catalog_visibility,published_by,published_at)
    values (station_id,'guide',station->>'slug',station->>'title',station->>'summary',station->>'topic',station->'content',
      publisher,'published','guided_only',publisher,now());
  insert into public.audit_log(action, target_type, target_id, metadata)
    values ('content_published','content',station_id,jsonb_build_object('release',release_config,'case','T01'));

  for snapshot in select value from jsonb_array_elements(materials->'revisions') loop
    material_source := (snapshot->>'sourceContentId')::uuid;
    projection_name := snapshot->>'projection';
    for item in select value from jsonb_array_elements(coalesce(snapshot#>'{payload,content,questions}',snapshot#>'{payload,content,cards}','[]')) loop
      insert into public.learning_items(id, source_content_id, item_kind, memory_version)
        values ((item->>'id')::uuid, material_source, 'question', (item->>'memoryVersion')::int)
        on conflict (id) do nothing;
      if not exists (select 1 from public.learning_items where id = (item->>'id')::uuid and source_content_id = material_source and item_kind = 'question' and memory_version = (item->>'memoryVersion')::int) then
        raise exception 'Question identity conflict';
      end if;
    end loop;
    insert into public.learning_resources(source_content_id, projection, adapter_key)
      values (material_source, projection_name, snapshot->>'adapterKey')
      on conflict (source_content_id, projection) do update set adapter_key = excluded.adapter_key
      where learning_resources.retired_at is null returning id into strict target_resource_id;
    insert into public.learning_resource_revisions(resource_id,revision_number,source_version,adapter_version,schema_version,payload_json,payload_hash)
      select target_resource_id, coalesce(max(r.revision_number),0)+1, (snapshot->>'sourceVersion')::int, (snapshot->>'adapterVersion')::int,
        1, snapshot->'payload', snapshot->>'hash' from public.learning_resource_revisions r where r.resource_id = target_resource_id;
  end loop;

  insert into public.learning_path_versions(path_id,version_number,policy_version,policy_json,release_notes)
    select path_id,5,policy_version,jsonb_set(policy_json,'{evidenceLevel}','"standard"'),release_config
    from public.learning_path_versions where id = peritoneum_base returning id into strict v1_revision;
  for source_unit in select * from public.learning_path_units where path_version_id = peritoneum_base order by position loop
    insert into public.learning_path_units(path_version_id,stable_key,pedagogy_version,title,position,objectives_json)
      values (v1_revision,source_unit.stable_key,source_unit.pedagogy_version + (source_unit.stable_key = 'unidad-2')::int,
        case when source_unit.stable_key = 'unidad-2' then station->>'title' else source_unit.title end, source_unit.position,
        case when source_unit.stable_key = 'unidad-2' then jsonb_build_array(materials->'objective') else source_unit.objectives_json end)
      returning id into target_unit_id;

    for source_step in select * from public.learning_path_steps where learning_path_steps.unit_id = source_unit.id order by position loop
      select value into replacement from jsonb_array_elements(materials->'replacements') where value->>'step' = source_step.stable_key;
      objective_ids := case when source_unit.stable_key = 'unidad-2' then jsonb_build_array(materials#>'{objective,id}') else source_step.objective_ids_json end;
      insert into public.learning_path_steps(unit_id,path_version_id,stable_key,pedagogy_version,title,position,is_essential,purpose,objective_ids_json,recommended_after_json)
        values (target_unit_id,v1_revision,source_step.stable_key,source_step.pedagogy_version + (replacement is not null)::int,
          coalesce(replacement->>'title',source_step.title),source_step.position,source_step.is_essential,
          coalesce(replacement->>'purpose',source_step.purpose),objective_ids,source_step.recommended_after_json)
        returning id into target_step_id;

      if replacement is null then
        insert into public.learning_step_options(step_id,path_version_id,resource_revision_id,source_content_id,projection,label,
          position,is_default,estimated_minutes,config_json,completion_rule_json,reward_identity,reward_version)
          select target_step_id,v1_revision,o.resource_revision_id,o.source_content_id,o.projection,o.label,
            o.position,o.is_default,o.estimated_minutes,o.config_json,o.completion_rule_json,o.reward_identity,o.reward_version
          from public.learning_step_options o where o.step_id = source_step.id;
      else
        projection_name := replacement->>'projection';
        material_source := case when replacement->>'material' = 'fundamentos' then peritoneum_id else station_id end;
        select r.id into strict target_resource_revision from public.learning_resource_revisions r join public.learning_resources lr on lr.id = r.resource_id
          where lr.source_content_id = material_source and lr.projection = projection_name
            and r.source_version = (case when material_source = peritoneum_id then 34 else 1 end);
        select coalesce(jsonb_agg(q->'id' order by ordinal),'[]') into selected_ids
          from public.learning_resource_revisions r cross join lateral jsonb_array_elements(coalesce(r.payload_json#>'{content,questions}',r.payload_json#>'{content,cards}','[]')) with ordinality as q(q,ordinal)
          where r.id = target_resource_revision;
        select coalesce(jsonb_agg(jsonb_build_object('itemId',item_id,'objectiveIds',objective_ids)),'[]') into mappings
          from jsonb_array_elements(selected_ids) as item_id;
        insert into public.learning_step_options(step_id,path_version_id,resource_revision_id,source_content_id,projection,label,
          position,is_default,estimated_minutes,config_json,completion_rule_json,reward_identity,reward_version)
          values (target_step_id,v1_revision,target_resource_revision,material_source,projection_name,
            case projection_name when 'guide' then 'Leer guía' when 'quiz' then 'Resolver cuestionario' else 'Practicar tarjetas' end,
            0,true,5,jsonb_build_object('selectedItemIds',selected_ids,'objectiveMappings',mappings),
            case projection_name when 'guide' then '{"type":"guide","confirmationRequired":true}'::jsonb
              when 'quiz' then '{"type":"quiz","completion":"submitted"}'::jsonb
              else jsonb_build_object('type','flashcards','minimumRated',jsonb_array_length(selected_ids)) end,gen_random_uuid(),1);
      end if;
    end loop;
  end loop;

  if (select count(*) from public.learning_step_options where path_version_id = v1_revision and source_content_id in (peritoneum_id,station_id)) <> 6 then
    raise exception 'Peritoneo must have six options with its own materials';
  end if;
  update public.learning_path_versions set status = 'archived', edit_version = edit_version + 1 where id = peritoneum_draft;
  insert into public.audit_log(action,target_type,target_id,metadata)
    values ('learning_path_draft_archived','learning_path',v1_path.id,jsonb_build_object('versionId',peritoneum_draft,'release',release_config));

  insert into public.learning_path_versions(path_id,version_number,policy_version,policy_json,release_notes,definition_v2_json)
    select path_id,3,policy_version,policy_json,release_config,v2_definition
    from public.learning_path_versions where id = abdominal_base returning id into strict v2_revision;
  insert into public.learning_v2_bindings(path_version_id,local_key,kind,topic_content_id,source_content_id,resource_revision_id,
    asset_id,document_sha256,asset_sha256,rights_status,rights_credit)
    select v2_revision,local_key,kind,topic_content_id,source_content_id,resource_revision_id,
      asset_id,document_sha256,asset_sha256,rights_status,rights_credit
    from public.learning_v2_bindings where path_version_id = abdominal_base;
  if not exists (select 1 from public.learning_v2_bindings where path_version_id = v2_revision and kind = 'topic') then
    raise exception 'The abdominal release is missing its topic binding';
  end if;

  update public.learning_path_versions set status = 'published', published_at = now(), published_by = publisher, edit_version = 2
    where id in (v1_revision,v2_revision);
  update public.learning_paths set published_version_id = v1_revision where id = v1_path.id;
  update public.learning_paths set published_version_id = v2_revision where id = v2_path.id;
  insert into public.audit_log(action,target_type,target_id,metadata) values
    ('learning_path_published','learning_path',v1_path.id,jsonb_build_object('versionId',v1_revision,'release',release_config,'case','T01')),
    ('learning_path_v2_published','learning_path',v2_path.id,jsonb_build_object('versionId',v2_revision,'release',release_config,'case','T43'));
end;
$release$;

select p.slug, v.version_number, v.status
from public.learning_paths p join public.learning_path_versions v on v.id = p.published_version_id
where p.slug in ('peritoneoslug','vascularizacion-abdomen') order by p.slug;

rollback;
