import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { ExamSubmissionSchema, QuizQuestionSchema, type QuestionBank } from "@cediah/contracts";

async function readGuides(pool: Pool, paid: boolean): Promise<QuestionBank["guides"]> {
  const { rows } = await pool.query<{
    id: string; title: string; subjects: string[]; topic: string; regions: unknown; questions: unknown[];
  }>(`select i.id, i.title, i.topic, i.content->'regions' as regions,
      i.content #> '{quiz,questions}' as questions,
      array_agg(distinct s.name order by s.name) as subjects
    from content_items i join content_subjects cs on cs.content_item_id=i.id
    join subjects s on s.id=cs.subject_id
    where i.kind='guide' and i.status='published' and i.catalog_visibility='catalog'
      and (not i.requires_subscription or $1)
      and jsonb_typeof(i.content #> '{quiz,questions}')='array'
    group by i.id order by i.title,i.id`, [paid]);
  return rows.flatMap(row => {
    const regions = Array.isArray(row.regions)
      ? row.regions.filter((value): value is string => typeof value === "string" && !!value.trim()) : [];
    const topics = regions.length ? regions : [row.topic.trim() || "Sin tema"];
    const questions = row.questions.flatMap((raw, index) => {
      const parsed = QuizQuestionSchema.safeParse(raw);
      if (!parsed.success) return [];
      // Bind the answer to the exact version shown, including guides without stable question IDs.
      const question = parsed.data;
      const key = createHash("sha256").update(JSON.stringify([row.id, question.id ?? index, question])).digest("hex");
      return [{ key, question }];
    });
    return questions.length ? [{ title: row.title, subjects: row.subjects, topics, questions }] : [];
  });
}

export function registerQuestionBank(app: FastifyInstance, pool: Pool | undefined,
  authenticate: (request: FastifyRequest) => Promise<string | 401 | 503>,
  canReadPaid: (request: FastifyRequest) => Promise<boolean>) {
  app.route({ url: "/v1/me/question-bank", method: ["GET", "POST"], async handler(request, reply) {
    reply.header("Cache-Control", "private, no-store");
    const owner = await authenticate(request);
    if (typeof owner === "number") return reply.code(owner).send({ error: "session_unavailable" });
    if (!pool) return reply.code(503).send({ error: "bank_unavailable" });
    const stats = async () => (await pool.query(`select count(*)::int as exams,
      coalesce(sum(answered),0)::int as answered, coalesce(sum(correct),0)::int as correct
      from question_bank_exams where user_id=$1`, [owner])).rows[0];
    if (request.method === "GET") {
      return { stats: await stats(), guides: await readGuides(pool, await canReadPaid(request)) };
    }
    const input = ExamSubmissionSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send({ error: "invalid_request" });
    const { id, answers } = input.data;
    const guides = await readGuides(pool, await canReadPaid(request));
    const available = new Map(guides.flatMap(g => g.questions.map(q => [q.key, q.question] as const)));
    let correct = 0;
    for (const [key, answer] of Object.entries(answers)) {
      const question = available.get(key);
      if (!question || answer >= question.options.length) return reply.code(409).send({ error: "question_changed" });
      if (question.correctOptionIndex === answer) correct++;
    }
    await pool.query(`insert into question_bank_exams(user_id,id,answered,correct)
      values($1,$2,$3,$4) on conflict do nothing`, [owner, id, Object.keys(answers).length, correct]);
    return stats();
  } });
}
