import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { QuestionBankSchema } from "@cediah/contracts";
import { registerQuestionBank } from "../src/question-bank.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")("grades accessible questions once per exam and account", async () => {
  const db = await createGuidedV2Postgres();
  const app = Fastify();
  const owner = randomUUID(), guest = randomUUID(), guide = randomUUID();
  registerQuestionBank(app, db.pool, async req => String(req.headers.actor ?? "") || 401,
    async req => req.headers.actor === owner);
  const call = (actor: string, payload?: object) => app.inject({
    url: "/v1/me/question-bank", method: payload ? "POST" : "GET", headers: { actor }, payload,
  });
  try {
    await db.pool.query("insert into auth_users(id,email,name) values($1,'a@example.test','A'),($2,'b@example.test','B')", [owner, guest]);
    const question = { prompt: "¿Cuál es la primera letra?", options: ["A", "B"], correctOptionIndex: 0 };
    await db.pool.query(`insert into content_items(id,kind,slug,title,summary,topic,content,author_user_id,status,catalog_visibility,published_at,published_by,requires_subscription)
      values($1,'guide','alfabeto','Letras','Resumen','Tema',$2,$3,'published','catalog',now(),$3,true)`,
    [guide, { quiz: { questions: [question, { ...question, options: ["A","A"] }] } }, owner]);
    await db.pool.query("insert into content_subjects(content_item_id, subject_id) select $1,id from subjects where slug='anatomia'", [guide]);
    expect((await call("")).statusCode).toBe(401);
    expect((await call(guest)).json().guides).toEqual([]);
    const { guides } = QuestionBankSchema.parse((await call(owner)).json());
    expect(guides[0]?.questions).toHaveLength(1);
    const key = guides[0]!.questions[0]!.key;
    const payload = { id: randomUUID(), answers: { [key]: 0 } };
    expect((await call(guest, payload)).statusCode).toBe(409);
    expect((await call(owner, { ...payload, correct: 9 })).statusCode).toBe(400);
    for (let i = 0; i < 2; i++) expect((await call(owner, payload)).json()).toEqual({ exams: 1, answered: 1, correct: 1 });
    expect((await call(owner, { id: randomUUID(), answers: { [key]: 1 } })).json()).toEqual({ exams: 2, answered: 2, correct: 1 });
    expect((await call(guest)).json().stats.exams).toBe(0);
    await db.pool.query("update content_items set catalog_visibility='guided_only' where id=$1", [guide]);
    expect((await call(owner, { ...payload, id: randomUUID() })).statusCode).toBe(409);
  } finally {
    await app.close();
    await db.close();
  }
}, 120000);
