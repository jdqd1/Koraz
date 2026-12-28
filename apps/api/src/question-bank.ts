import { sql } from "kysely";
import type { DatabaseClient } from "./db/database.js";
import { retainImages, deleteRemovedImages } from "./guide-image-cleanup.js";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { BankActionSchema, BankEditSchema, QuizQuestionSchema, type BankAdmin } from "@cediah/contracts";

async function readGuides(pool: Pool, paid: boolean) {
  const { rows } = await pool.query<{
    id: string;
    title: string;
    subjects: string[];
    topic: string;
    regions: unknown;
    questions: unknown[];
  }>(
    `select i.id, i.title, i.topic, i.content->'regions' as regions,
      i.content #> '{quiz,questions}' as questions,
      array_agg(distinct s.name order by s.name) as subjects
    from content_items i join content_subjects cs on cs.content_item_id=i.id
    join subjects s on s.id=cs.subject_id
    where i.kind='guide' and i.status='published' and i.catalog_visibility='catalog'
      and (not i.requires_subscription or $1)
      and jsonb_typeof(i.content #> '{quiz,questions}')='array'
    group by i.id order by i.title,i.id`,
    [paid],
  );
  return rows.flatMap((row) => {
    const regions = Array.isArray(row.regions)
      ? row.regions.filter((value): value is string => typeof value === "string" && !!value.trim())
      : [];
    const topics = regions.length ? regions : [row.topic.trim() || "Sin tema"];
    const questions = row.questions.flatMap((raw, index) => {
      const parsed = QuizQuestionSchema.safeParse(raw);
      if (!parsed.success) return [];
      // Bind the answer to the exact version shown, including guides without stable question IDs.
      const question = parsed.data;
      const key = createHash("sha256")
        .update(JSON.stringify([row.id, question.id ?? index, question]))
        .digest("hex");
      return [{ key, question, image: undefined as string | undefined }];
    });
    return questions.length ? [{ id: row.id, title: row.title, subjects: row.subjects, topics, questions }] : [];
  });
}

async function standalone(pool: Pool, admin: boolean) {
  const { rows } = await pool.query<BankAdmin["items"][number] & { image: string | null }>(
    `select q.id, s.name as subject, q.topic, q.question, q.archived, q.version, q.image
     from bank_questions q left join subjects s on q.subject_id=s.id
     where $1 or not q.archived order by q.id`,
    [admin],
  );
  return rows.map((row) => ({
    ...row,
    image: row.image ?? undefined,
    guide: null,
    subjects: row.subject ? [row.subject] : [],
  }));
}

async function catalog(pool: Pool, paid: boolean) {
  const guides = await readGuides(pool, paid);
  for (const row of await standalone(pool, false)) {
    const key = createHash("sha256")
      .update(JSON.stringify([row.id, row.question, row.image]))
      .digest("hex");
    guides.push({
      id: row.id,
      title: "",
      subjects: [row.subject ?? "Sin materia"],
      topics: [row.topic || "Sin tema"],
      questions: [{ key, question: row.question, image: row.image }],
    });
  }
  return guides;
}

const summary = "id,title,mode,completed_at as date,seconds,answered,correct";

export function registerQuestionBank(
  app: FastifyInstance,
  pool: Pool | undefined,
  authenticate: (request: FastifyRequest) => Promise<string | 401 | 503>,
  canReadPaid: (request: FastifyRequest) => Promise<boolean>,
  isAdmin: (request: FastifyRequest) => Promise<boolean>,
  database: DatabaseClient | undefined,
) {
  app.route({
    url: "/v1/admin/question-bank",
    method: ["GET", "POST"],
    async handler(request, reply) {
      reply.header("Cache-Control", "private, no-store");
      if (!pool || !database) return reply.code(503).send({ error: "bank_unavailable" });
      if (!(await isAdmin(request))) return reply.code(403).send({ error: "forbidden" });
      const subjects = (await pool.query<{ id: string; name: string }>("select id,name from subjects order by name"))
        .rows;
      if (request.method === "POST") {
        const edit = BankEditSchema.safeParse(request.body);
        if (!edit.success) return reply.code(400).send({ error: "invalid_question" });
        const { id, version, subject, topic, question, archived, image } = edit.data;
        const subjectId = subjects.find((s) => s.name === subject)?.id;
        if (subject && !subjectId) return reply.code(400).send({ error: "unknown_subject" });
        const root = process.env.GUIDE_IMAGE_DIR;
        const asImage = (src?: string) => ({ type: "image", attrs: { src } });
        const saved = await database.transaction().execute(async (tx) => {
          if (image && (!root || !(await retainImages(tx, root, asImage(image))))) return null;
          if (!id) {
            await sql`insert into bank_questions(subject_id,topic,question,archived,image)
            values(${subjectId ?? null},${topic},${JSON.stringify(question)},${archived},${image ?? null})`.execute(tx);
            return {};
          }
          const old = (
            await sql<{ image: string | null }>`select image from bank_questions
          where id=${id} and version=${version} for update`.execute(tx)
          ).rows[0];
          if (!old) return null;
          await sql`update bank_questions set subject_id=${subjectId ?? null},topic=${topic},question=${JSON.stringify(question)},
          archived=${archived},image=${image ?? null},version=version+1 where id=${id}`.execute(tx);
          return { previous: old.image };
        });
        if (!saved) return reply.code(409).send({ error: "question_changed" });
        if (root && saved.previous && saved.previous !== image) {
          await deleteRemovedImages(database, root, asImage(saved.previous), asImage(image)).catch((error) =>
            request.log.warn({ error }, "Bank image cleanup failed"),
          );
        }
      }
      const guides = await readGuides(pool, true);
      const items = guides.flatMap((g) =>
        g.questions.map(({ question }) => ({
          id: g.id,
          guide: g.title,
          subjects: g.subjects,
          subject: null,
          topic: g.topics.join(", "),
          question,
          archived: false,
          version: 0,
        })),
      );
      return { subjects: subjects.map((s) => s.name), items: [...(await standalone(pool, true)), ...items] };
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
        const guides = await catalog(pool, await canReadPaid(request));
        const { rows } = await pool.query(
          `select ${summary},outcomes from question_bank_exams
        where user_id=$1 order by completed_at desc nulls last,id`,
          [owner],
        );
        const marks = new Set(
          (await pool.query("select key from bank_marks where user_id=$1", [owner])).rows.map((r) => r.key),
        );
        const attempts = new Map<string, Set<boolean>>();
        for (const row of rows) {
          for (const [key, hit] of Object.entries<boolean>(row.outcomes)) {
            if (!attempts.has(key)) attempts.set(key, new Set());
            attempts.get(key)!.add(hit);
          }
        }
        return {
          history: rows.map((r) => ({
            id: r.id,
            title: r.title,
            mode: r.mode,
            date: r.date,
            seconds: r.seconds,
            answered: r.answered,
            correct: r.correct,
          })),
          guides: guides.map(({ title, subjects, topics, questions }) => ({
            title,
            subjects,
            topics,
            questions: questions.map(({ key, image }) => {
              const hits = attempts.get(key);
              return {
                key,
                marked: marks.has(key),
                hasImage: !!image,
                last: hits?.values().next().value ?? null,
                correct: !!hits?.has(true),
                incorrect: !!hits?.has(false),
              };
            }),
          })),
        };
      }
      const input = BankActionSchema.safeParse(request.body);
      if (!input.success) return reply.code(400).send({ error: "invalid_request" });
      const data = input.data;
      const conflict = () => reply.code(409).send({ error: "question_changed" });
      const session =
        data.action === "start"
          ? null
          : (
              await pool.query<{ keys: string[]; mode: string }>(
                "select keys,mode from bank_sessions where user_id=$1 and id=$2",
                [owner, data.id],
              )
            ).rows[0];
      if (data.action !== "start" && !session) {
        if (data.action === "finish") {
          const saved = await pool.query(`select ${summary} from question_bank_exams where user_id=$1 and id=$2`, [
            owner,
            data.id,
          ]);
          if (saved.rowCount) return saved.rows[0];
        }
        return conflict();
      }
      if (data.action === "mark") {
        if (!session?.keys.includes(data.key)) return conflict();
        await pool.query(
          data.marked
            ? "insert into bank_marks values($1,$2) on conflict do nothing"
            : "delete from bank_marks where user_id=$1 and key=$2",
          [owner, data.key],
        );
        return { marked: data.marked };
      }
      const guides = await catalog(pool, await canReadPaid(request));
      const available = new Map(guides.flatMap((g) => g.questions.map((q) => [q.key, q] as const)));
      if (data.action === "start") {
        if (data.keys.some((key) => !available.has(key))) return conflict();
        await pool.query("delete from bank_sessions where user_id=$1 and started_at < now()-interval '7 days'", [
          owner,
        ]);
        const { rows } = await pool.query(
          "insert into bank_sessions(user_id,title,mode,keys) values($1,$2,$3,$4) returning id",
          [owner, data.title, data.mode, data.keys],
        );
        return {
          id: rows[0].id,
          questions: data.keys.map((key) => {
            const { question, image } = available.get(key)!;
            return { key, prompt: question.prompt, options: question.options, image };
          }),
        };
      }
      if (!session) return conflict();
      if (data.action === "check") {
        const q = available.get(data.key)?.question;
        if (session.mode !== "study" || !session.keys.includes(data.key) || !q || data.answer >= q.options.length)
          return conflict();
        return { correctOptionIndex: q.correctOptionIndex, explanation: q.explanation };
      }
      if (data.answers.length !== session.keys.length) return conflict();
      const outcomes: Record<string, boolean> = {};
      for (const [i, key] of session.keys.entries()) {
        const q = available.get(key)?.question;
        const answer = data.answers[i]!;
        if (!q || answer >= q.options.length) return conflict();
        outcomes[key] = q.correctOptionIndex === answer;
      }
      const { rows } = await pool.query(
        `with finished as (
      delete from bank_sessions where user_id=$1 and id=$2 returning *)
      insert into question_bank_exams(user_id,id,title,mode,completed_at,seconds,answered,correct,outcomes)
      select user_id,id,title,mode,now(),greatest(0,extract(epoch from now()-started_at)::int),cardinality(keys),$3,$4
      from finished returning ${summary}`,
        [owner, data.id, Object.values(outcomes).filter(Boolean).length, outcomes],
      );
      return rows[0] ?? conflict();
    },
  });
}
