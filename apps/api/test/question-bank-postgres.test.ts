import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { QuestionBankSchema } from "@cediah/contracts";
import { registerQuestionBank } from "../src/question-bank.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")(
  "grades accessible questions once per exam and account",
  async () => {
    const db = await createGuidedV2Postgres();
    const app = Fastify();
    const owner = randomUUID(),
      guest = randomUUID(),
      guide = randomUUID();
    registerQuestionBank(
      app,
      db.pool,
      async (req) => String(req.headers.actor ?? "") || 401,
      async (req) => req.headers.actor === owner,
      async (req) => req.headers.actor === owner,
      db.database,
    );
    const call = (actor: string, payload?: object) =>
      app.inject({
        url: "/v1/me/question-bank",
        method: payload ? "POST" : "GET",
        headers: { actor },
        payload,
      });
    try {
      await db.pool.query(
        "insert into auth_users(id,email,name) values($1,'a@example.test','A'),($2,'b@example.test','B')",
        [owner, guest],
      );
      const question = { prompt: "¿Cuál es la primera letra?", options: ["A", "B"], correctOptionIndex: 0 };
      await db.pool.query(
        `insert into content_items(id,kind,slug,title,summary,topic,content,author_user_id,status,catalog_visibility,published_at,published_by,requires_subscription)
      values($1,'guide','alfabeto','Letras','Resumen','Tema',$2,$3,'published','catalog',now(),$3,true)`,
        [guide, { quiz: { questions: [question, { ...question, options: ["A", "A"] }] } }, owner],
      );
      await db.pool.query(
        "insert into content_subjects(content_item_id, subject_id) select $1,id from subjects where slug='anatomia'",
        [guide],
      );
      expect((await call("")).statusCode).toBe(401);
      expect((await call(guest)).json().guides).toEqual([]);
      const { guides } = QuestionBankSchema.parse((await call(owner)).json());
      expect(guides[0]?.questions).toHaveLength(1);
      const key = guides[0]!.questions[0]!.key;
      expect(JSON.stringify(guides)).not.toContain("prompt");
      const start = { action: "start", mode: "exam", title: "Prueba", keys: [key] };
      expect((await call(guest, start)).statusCode).toBe(409);
      const opened = (await call(owner, start)).json();
      expect(opened.questions[0].prompt).toBe(question.prompt);
      expect(opened.questions[0]).not.toHaveProperty("correctOptionIndex");
      const { id } = opened;
      expect((await call(owner, { action: "check", id, key, answer: 1 })).statusCode).toBe(409);
      const payload = { action: "finish", id, answers: [0] };
      expect((await call(guest, payload)).statusCode).toBe(409);
      expect((await call(owner, { ...payload, correct: 9 })).statusCode).toBe(400);
      expect((await call(owner, { action: "mark", id, key, marked: true })).statusCode).toBe(200);
      for (let i = 0; i < 2; i++)
        expect((await call(owner, payload)).json()).toMatchObject({ answered: 1, correct: 1 });
      const bank = QuestionBankSchema.parse((await call(owner)).json());
      expect(bank.history).toHaveLength(1);
      expect(bank.guides[0]?.questions[0]).toMatchObject({ marked: true, last: true });
      expect((await call(guest)).json().history).toEqual([]);
      const study = (await call(owner, { ...start, mode: "study" })).json();
      expect((await call(owner, { action: "check", id: study.id, key, answer: 1 })).json().correctOptionIndex).toBe(0);
      await db.pool.query("update content_items set catalog_visibility='guided_only' where id=$1", [guide]);
      expect((await call(owner, { ...payload, id: study.id })).statusCode).toBe(409);
      const admin = (actor: string, payload?: object) =>
        app.inject({
          url: "/v1/admin/question-bank",
          method: payload ? "POST" : "GET",
          headers: { actor },
          payload,
        });
      const item = { question, subject: null, topic: "Letras", archived: false };
      expect((await admin(guest, item)).statusCode).toBe(403);
      expect((await admin(guest)).statusCode).toBe(403);
      const saved = (await admin(owner, item)).json().items[0];
      expect((await call(guest)).json().guides).toHaveLength(1);
      const change = { ...item, id: saved.id, version: saved.version, archived: true };
      expect((await admin(owner, change)).statusCode).toBe(200);
      expect((await admin(owner, change)).statusCode).toBe(409);
      expect((await call(guest)).json().guides).toEqual([]);
    } finally {
      await app.close();
      await db.close();
    }
  },
  120000,
);
