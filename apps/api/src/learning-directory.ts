import { LearningDirectorySchema } from "@cediah/contracts";
import { sql } from "kysely";
import { z } from "zod";
import type { DatabaseClient } from "./db/database.js";

const name = z.string().trim().min(1).max(120);
const id = z.uuid();
export const directoryChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("createUnit"), subjectId: id, name }),
  z.strictObject({ action: z.literal("renameUnit"), unitId: id, name }),
  z.strictObject({ action: z.literal("removeUnit"), unitId: id }),
  z.strictObject({ action: z.literal("create"), subjectId: id, name, unitId: id.optional() }),
  z.strictObject({ action: z.literal("rename"), topicId: id, name }),
  z.strictObject({ action: z.literal("remove"), topicId: id }),
  z.strictObject({ action: z.literal("relocate"), topicId: id, subjectId: id.nullable(), destination: id, unitId: id.optional() }),
  z.strictObject({ action: z.literal("move"), pathId: id, subjectId: id, topicId: id }),
  z.strictObject({ action: z.literal("order"), level: z.enum(["subjects","topics","paths"]),
    unitId: id.nullable().optional(), subjectId: id.optional(), topicId: id.optional(), ids: z.array(id).min(2).max(5000) }),
]);

export async function readDirectory(db: DatabaseClient, actor: string, manage: boolean, all: boolean, pathId?: string) {
  const [subjects, units, topics, paths] = await Promise.all([
    sql`select id,name from subjects order by learning_position,name,id`.execute(db),
    sql`select id,name,subject_id as "subjectId" from learning_catalog_units order by name,id`.execute(db),
    sql`select t.id,t.title,l.catalog_unit_id as "unitId",l.subject_id as "subjectId" from content_items t
      left join content_subjects l on l.content_item_id=t.id
      where t.kind='topic' and t.status<>'archived'
        and (${all} or t.author_user_id=${actor} or (t.status='published' and t.catalog_visibility='catalog'))
      order by l.learning_position,t.title,t.id`.execute(db),
    pathId === "new" ? { rows: [] } : sql`select c.id,c.location from learning_catalog c join learning_paths p on p.id=c.id
      where (${all} or p.created_by=${actor}) and p.trashed_at is null
      ${pathId ? sql`and c.id=${pathId}` : sql``}
      order by p.catalog_position,p.title,p.id`.execute(db),
  ]);
  return LearningDirectorySchema.parse({ manage, units: units.rows, subjects: subjects.rows, topics: topics.rows, paths: paths.rows });
}

export function changeDirectory(db: DatabaseClient, actor: string, change: z.infer<typeof directoryChange>) {
  return db.transaction().execute(async tx => {
    await sql`select pg_advisory_xact_lock(hashtext('learning-directory'))`.execute(tx);
    let target: string;
    if ((change.action === "create" || change.action === "relocate") && change.unitId) {
      const subject = change.action === "create" ? change.subjectId : change.destination;
      if (!(await sql`select from learning_catalog_units where id=${change.unitId} and subject_id=${subject}`.execute(tx)).rows.length) return null;
    }
    if (change.action === "createUnit") {
      const result = await sql<{id:string}>`insert into learning_catalog_units(subject_id,name)
        select id,${change.name} from subjects where id=${change.subjectId} on conflict do nothing returning id`.execute(tx);
      if (!result.rows[0]) return null;
      target = result.rows[0].id;
    } else if (change.action === "renameUnit" || change.action === "removeUnit") {
      target = change.unitId;
      const result = change.action === "renameUnit"
        ? await sql`update learning_catalog_units u set name=${change.name} where id=${target}
          and not exists(select from learning_catalog_units where subject_id=u.subject_id and id<>u.id and lower(name)=lower(${change.name}))`.execute(tx)
        : await sql`delete from learning_catalog_units where id=${target}
          and not exists(select from content_subjects where catalog_unit_id=${target})`.execute(tx);
      if (!result.numAffectedRows) return null;
    } else if (change.action === "create") {
      const result = await sql<{id:string}>`
        insert into content_items(kind,slug,title,summary,topic,content,status,author_user_id,published_by,published_at,requires_subscription)
        select 'topic','tema-'||gen_random_uuid(),${change.name},${change.name},${change.name},
          jsonb_build_object('introduction',${change.name}::text,'objectives','[]'::jsonb,'regions','[]'::jsonb),
          'published',${actor},${actor},now(),false from subjects where id=${change.subjectId}
          and not exists(select 1 from content_items t join content_subjects l on l.content_item_id=t.id
            where l.subject_id=${change.subjectId} and t.kind='topic' and t.status<>'archived' and lower(t.title)=lower(${change.name}))
        returning id`.execute(tx);
      if (!result.rows[0]) return null;
      target = result.rows[0].id;
      await sql`insert into content_subjects(content_item_id,subject_id,catalog_unit_id)
        values(${target},${change.subjectId},${change.unitId ?? null})`.execute(tx);
    } else if (change.action === "rename") {
      target = change.topicId;
      const result = await sql`update content_items set title=${change.name}, version=version+1, updated_at=now()
        where id=${target} and kind='topic' and status<>'archived' and not exists(
          select 1 from content_subjects a join content_subjects b using(subject_id)
          join content_items t on t.id=b.content_item_id where a.content_item_id=${target}
          and t.id<>${target} and t.kind='topic' and t.status<>'archived' and lower(t.title)=lower(${change.name}))`.execute(tx);
      if (!result.numAffectedRows) return null;
    } else if (change.action === "remove") {
      target = change.topicId;
      const result = await sql`update content_items set status='archived',version=version+1,updated_at=now()
        where id=${target} and kind='topic' and status<>'archived'
        and not exists(select from learning_paths where topic_content_id=${target} or catalog_topic_id=${target})
        and not exists(select from learning_v2_bindings where topic_content_id=${target})`.execute(tx);
      if (!result.numAffectedRows) return null;
      await sql`update content_subjects set catalog_unit_id=null where content_item_id=${target}`.execute(tx);
    } else if (change.action === "relocate") {
      target = change.topicId;
      const allowed = await sql`select t.id from content_items t where t.id=${target} and t.kind='topic'
        and t.status<>'archived' and exists(select from subjects where id=${change.destination})
        and not exists(select from content_subjects l join content_items sibling on sibling.id=l.content_item_id
          where l.subject_id=${change.destination} and sibling.id<>t.id and sibling.kind='topic' and lower(sibling.title)=lower(t.title)
          and sibling.status<>'archived') for update`.execute(tx);
      if (!allowed.rows.length) return null;
      const result = change.subjectId
        ? await sql`update content_subjects set subject_id=${change.destination},catalog_unit_id=${change.unitId ?? null},learning_position=default
            where content_item_id=${target} and subject_id=${change.subjectId}`.execute(tx)
        : await sql`insert into content_subjects(content_item_id,subject_id,catalog_unit_id)
            select ${target},${change.destination},${change.unitId ?? null} where not exists(select from content_subjects where content_item_id=${target})`.execute(tx);
      if (!result.numAffectedRows) return null;
    } else if (change.action === "move") {
      target = change.pathId;
      const result = await sql`update learning_paths set catalog_topic_id=${change.topicId},catalog_subject_id=${change.subjectId},
        catalog_position=default where id=${target} and trashed_at is null and exists(
          select 1 from content_subjects l join content_items t on t.id=l.content_item_id
          where t.id=${change.topicId} and l.subject_id=${change.subjectId} and t.kind='topic'
          and t.status='published' and t.catalog_visibility='catalog')`.execute(tx);
      if (!result.numAffectedRows) return null;
    } else {
      const { level, ids, subjectId, topicId } = change;
      target = ids[0]!;
      const siblings = level === "subjects" ? sql`select id from subjects`
        : level === "topics" ? sql`select t.id from content_items t join content_subjects l on l.content_item_id=t.id
          where t.kind='topic' and t.status<>'archived' and l.subject_id=${subjectId ?? null}
          ${change.unitId === undefined ? sql`` : sql`and l.catalog_unit_id is not distinct from ${change.unitId}`}`
        : sql`select c.id from learning_catalog c join learning_paths p on p.id=c.id where p.trashed_at is null
          and c.subject_id=${subjectId ?? null} and c.topic_id=${topicId ?? null}`;
      const current = new Set((await sql<{id:string}>`${siblings}`.execute(tx)).rows.map(row => row.id));
      if (current.size !== ids.length || !ids.every(key => current.delete(key))) return null;
      const positions = sql`unnest(${ids}::uuid[]) with ordinality as pos(key,n)`;
      if (level === "subjects") await sql`update subjects set learning_position=pos.n from ${positions} where id=pos.key`.execute(tx);
      else if (level === "topics") await sql`update content_subjects set learning_position=pos.n from ${positions}
        where content_item_id=pos.key and subject_id=${subjectId!}`.execute(tx);
      else await sql`update learning_paths set catalog_position=pos.n from ${positions} where id=pos.key`.execute(tx);
    }
    await tx.insertInto("audit_log").values({ actor_user_id: actor, action: "learning_directory_" + change.action,
      target_type: "learning_catalog", target_id: target, metadata: change }).execute();
    return { id: target };
  });
}
