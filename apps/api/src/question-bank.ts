import { sql } from "kysely";
import type { DatabaseClient } from "./db/database.js";
import { retainImages, deleteRemovedImages } from "./guide-image-cleanup.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { BankActionSchema, BankBulkSchema, BankEditSchema, QuizQuestionSchema } from "@cediah/contracts";
import { BankDeleteSchema, BankRemoveBranchSchema } from "@cediah/contracts";
import { manageBank, removeBranch } from "./bank-folders.js";
import { bankPage } from "./bank-page.js";
import { addCards, summary, finish, review } from "./bank-results.js";

function images(src: string | null | undefined, { moreImages = [], explanationImages = [] }: { moreImages?: string[]; explanationImages?: string[] }) {
  return [src, ...moreImages, ...explanationImages].filter(Boolean).map((src) => ({ type: "image", attrs: { src } }));
}

// Only identifiers for distinct selectable groups cross the wire. A multi-subject item belongs to one group.
const metadata = `select b.revision,coalesce(source_title,'') as title,
 case when s.id is not null then array[s.name] when cardinality(source_subjects)>0 then source_subjects else array['Sin materia'] end as subjects,
 case when cardinality(source_topics)>0 then source_topics else array[coalesce(nullif(topic,''),'Sin tema')] end as topics,
 (b.question->>'difficulty')::int as difficulty, image is not null as "hasImage",m.key is not null as marked,p.last,coalesce(p.correct,false) as correct,coalesce(p.incorrect,false) as incorrect
 from bank_items b left join subjects s on s.id=b.subject_id
 left join bank_marks m on m.user_id=$1 and m.key=b.revision
 left join bank_progress p on p.user_id=$1 and p.key=b.revision
 where not archived and not source_hidden and (not source_paid or $2)`;
const grouping = 'title,subjects,topics,difficulty,"hasImage",marked,last,correct,incorrect';

export function registerQuestionBank(
  app: FastifyInstance,
  pool: Pool | undefined,
  authenticate: (request: FastifyRequest) => Promise<string | 401 | 503>,
  canReadPaid: (request: FastifyRequest) => Promise<boolean>,
  isAdmin: (request: FastifyRequest) => Promise<boolean>,
  database: DatabaseClient | undefined,
) {
  app.route({
    bodyLimit: 10 * 1024 * 1024,
    url: "/v1/admin/question-bank",
    method: ["GET", "POST"],
    async handler(request, reply) {
      reply.header("Cache-Control", "private, no-store");
      if (!pool || !database) return reply.code(503).send({ error: "bank_unavailable" });
      if (!(await isAdmin(request))) return reply.code(403).send({ error: "forbidden" });
      if (request.method === "GET") {
        const page = await bankPage(pool, request.query);
        return page ?? reply.code(400).send({ error: "invalid_filter" });
      }
      const managed = await manageBank(database, request.body);
      if (managed !== null) return managed ? { saved: true } : reply.code(409).send({ error: "bank_conflict" });
      const deletion = BankDeleteSchema.safeParse(request.body);
      const branch = BankRemoveBranchSchema.safeParse(request.body);
      if (branch.success || deletion.success) {
        let rows;
        if (deletion.success) {
          const items = "items" in deletion.data ? deletion.data.items : [deletion.data];
          const removed = await pool.query<{ image: string | null; question: { moreImages?: string[]; explanationImages?: string[] } }>(
            `with old as (
              select b.id,b.image,b.question from bank_items b
              join jsonb_to_recordset($1::jsonb) as picked(id uuid,version int) using(id,version)
              where not b.removed order by b.id for update of b
            )
            update bank_items b set removed=true,archived=true,image=null,question=b.question-'moreImages'-'explanationImages',version=version+1
            from old where old.id=b.id and (select count(distinct id) from old)=$2
            returning old.image,old.question`,
            [JSON.stringify(items), items.length],
          );
          rows = removed.rowCount ? removed.rows : null;
        } else {
          rows = await removeBranch(database, branch.data!);
        }
        if (!rows) return reply.code(409).send({ error: "question_changed" });
        const root = process.env.GUIDE_IMAGE_DIR;
        if (root) {
          const previous = rows.flatMap((row) => images(row.image, row.question));
          await deleteRemovedImages(database, root, previous, null).catch(
            (error) => request.log.warn({ error }, "Bank image cleanup failed"),
          );
        }
        return { saved: true };
      }
      const bulk = BankBulkSchema.safeParse(request.body);
      if (bulk.success) {
        const { items, archived } = bulk.data;
        const ok = await database.transaction().execute(async (tx) => {
          const locked = await sql<{ id: string; question: unknown }>`select id,question from bank_items b join
          jsonb_to_recordset(${JSON.stringify(items.map((x) => ({ item_id: x.id, rev: x.version })))}::jsonb) as picked(item_id uuid,rev int) on b.id=picked.item_id and b.version=picked.rev
          where not removed order by b.id for update of b`.execute(tx);
          if (
            locked.rows.length !== items.length ||
            (!archived && locked.rows.some((r) => !QuizQuestionSchema.safeParse(r.question).success))
          )
            return false;
          await sql`update bank_items set archived=${archived},version=version+1 where id=any(${items.map((x) => x.id)}::uuid[]) and archived<>${archived}`.execute(
            tx,
          );
          return true;
        });
        return ok ? { saved: true } : reply.code(409).send({ error: "question_changed" });
      }
      if (request.method === "POST") {
        const edit = BankEditSchema.safeParse(request.body);
        if (!edit.success) return reply.code(400).send({ error: "invalid_question" });
        const { id, version, subject, topic, question, archived, image } = edit.data;
        if (
          subject &&
          !(
            await pool.query(
              "select 1 from bank_folders where subject=$1 union all select 1 from bank_locations where subject=$1 limit 1",
              [subject],
            )
          ).rowCount
        )
          return reply.code(400).send({ error: "unknown_subject" });
        const names = subject ? [subject] : [];
        const label = topic || "Sin tema";
        const root = process.env.GUIDE_IMAGE_DIR;
        const currentImages = images(image, question);
        const saved = await database.transaction().execute(async (tx) => {
          if (currentImages.length && (!root || !(await retainImages(tx, root, currentImages)))) return null;
          if (!id) {
            await sql`insert into bank_items(source_subjects,topic,question,archived,image)
            values(${names}::text[],${label},${JSON.stringify(question)},${archived},${image ?? null})`.execute(tx);
            return {};
          }
          const old = (
            await sql<{
              image: string | null;
              question: { moreImages?: string[]; explanationImages?: string[] };
            }>`select image,question from bank_items
          where id=${id} and version=${version} and not removed for update`.execute(tx)
          ).rows[0];
          if (!old) return null;
          await sql`update bank_items set source_subjects=case when source_subjects[1]=${subject} then source_subjects else ${names}::text[] end,
          source_topics=case when topic=${topic} then source_topics else '{}' end,
          subject_id=null,topic=${label},question=${JSON.stringify(question)},
          reported=false,archived=${archived},image=${image ?? null},version=version+1 where id=${id}`.execute(tx);
          return { previous: images(old.image, old.question) };
        });
        if (!saved) return reply.code(409).send({ error: "question_changed" });
        if (root && saved.previous) {
          await deleteRemovedImages(database, root, saved.previous, currentImages).catch((error) =>
            request.log.warn({ error }, "Bank image cleanup failed"),
          );
        }
      }
      return { saved: true };
    },
  });

  app.route({
    url: "/v1/me/question-bank",
    method: ["GET", "POST"],
    async handler(request, reply) {
      reply.header("Cache-Control", "private, no-store");
      const owner = await authenticate(request);
      if (typeof owner === "number") return reply.code(owner).send({ error: "session_unavailable" });
      if (!pool) return reply.code(503).send({ error: "bank_unavailable" });

      if (request.method === "GET") {
        const history = (
          await pool.query(
            `select ${summary} from question_bank_exams where user_id=$1 order by completed_at desc nulls last,id`,
            [owner],
          )
        ).rows;
        const groups = await pool.query(
          `select g.*, coalesce((
             select json_agg(json_build_object('subject', f.subject, 'topic', f.topic, 'unit', f.unit))
             from bank_folders f where f.unit is not null
               and f.subject = any(g.subjects) and f.topic = any(g.topics)
           ), '[]'::json) as units
           from (select ${grouping},min(revision) as key,count(*)::int as count from (${metadata}) m group by ${grouping}) g`,
          [owner, await canReadPaid(request)],
        );
        return {
          history,
          guides: groups.rows.map(({ title, subjects, topics, units, ...group }) => ({
            title,
            subjects,
            topics,
            units,
            questions: [group],
          })),
        };
      }
      const input = BankActionSchema.safeParse(request.body);
      if (!input.success) return reply.code(400).send({ error: "invalid_request" });
      const data = input.data;
      const conflict = () => reply.code(409).send({ error: "question_changed" });
      if (data.action === "cards")
        return (
          (await addCards(pool, owner, data.id, data.deck, await canReadPaid(request))) ??
          reply.code(404).send({ error: "not_found" })
        );
      if (data.action === "review") {
        return (await review(pool, owner, data.id)) ?? reply.code(404).send({ error: "not_found" });
      }
      if (data.action === "mark") {
        const found = await pool.query("select 1 from bank_sessions where user_id=$1 and id=$2 and $3=any(keys)", [
          owner,
          data.id,
          data.key,
        ]);
        if (!found.rowCount) return conflict();
        await pool.query(
          data.marked
            ? "insert into bank_marks values($1,$2) on conflict do nothing"
            : "delete from bank_marks where user_id=$1 and key=$2",
          [owner, data.key],
        );
        return { marked: data.marked };
      }
      const paid = await canReadPaid(request);
      if (data.action === "report") {
        const result = await pool.query(
          `update bank_items b set reported=true from bank_sessions s
           where s.user_id=$1 and s.id=$2 and $3=any(s.keys) and b.revision=$3
           and not archived and not source_hidden and (not source_paid or $4)`,
          [owner, data.id, data.key, paid],
        );
        return result.rowCount ? { reported: true } : conflict();
      }
      if (data.action === "finish") return (await finish(pool, owner, data.id, data.answers, paid)) ?? conflict();
      if (data.action === "check") {
        const { rows } = await pool.query(
          `update bank_sessions s set checked=checked || jsonb_build_object($3::text,$4::int)
        from bank_items b where user_id=$1 and s.id=$2 and $3=any(keys) and b.revision=$3
        and (not checked ? $3 or (checked->>$3)::int is not distinct from $4) and ($4 is null or $4 < jsonb_array_length(question->'options'))
        and not archived and not source_hidden and (not source_paid or $5) returning b.question,s.mode`,
          [owner, data.id, data.key, data.answer, paid],
        );
        const q = rows[0]?.question;
        if (q && rows[0].mode !== "study") return { correctOptionIndex: q.correctOptionIndex, explanation: "" };
        return q
          ? {
              correctOptionIndex: q.correctOptionIndex,
              explanation: q.explanation,
              explanationImages: q.explanationImages,
              rationales: q.rationales,
            }
          : conflict();
      }
      const size = data.count ?? data.keys.length;
      if (size > 500) return conflict();
      let keys = data.keys;
      if (!data.repeat) {
        const picked = await pool.query(
          `select revision from (
        select revision,last,min(revision) over(partition by ${grouping}) as k from (${metadata}) m
      ) groups where k=any($3) order by case when $4 then case when last=false then 0 when last is null then 1 else 2 end end,random() limit $5`,
          [owner, paid, keys, data.adaptive ?? false, size],
        );
        keys = picked.rows.map((r) => r.revision);
      }
      if (keys.length !== size) return conflict();
      const { rows } = await pool.query(
        `select b.revision as key,b.question,b.image,
       case when cardinality(b.source_topics)>0 then b.source_topics else array[coalesce(nullif(b.topic,''),'Sin tema')] end as topics,
       m.key is not null as marked
     from unnest($1::text[]) with ordinality a(key,pos) join bank_items b on b.revision=a.key
     left join bank_marks m on m.key=a.key and m.user_id=$3
     where not b.archived and not b.source_hidden and (not b.source_paid or $2) order by a.pos`,
        [keys, paid, owner],
      );
      if (rows.length !== size || rows.some((r) => !QuizQuestionSchema.safeParse(r.question).success))
        return conflict();
      await pool.query("delete from bank_sessions where user_id=$1 and started_at < now()-interval '7 days'", [owner]);
      const session = await pool.query(
        "insert into bank_sessions(user_id,title,mode,keys) values($1,$2,$3,$4) returning id",
        [owner, data.title, data.mode, keys],
      );
      return {
        id: session.rows[0].id,
        questions: rows.map(({ key, question, image, marked, topics }) => ({
          topics,
          key,
          marked,
          difficulty: question.difficulty,
          moreImages: question.moreImages,
          prompt: question.prompt,
          options: question.options,
          image: image ?? undefined,
        })),
      };
    },
  });
}
