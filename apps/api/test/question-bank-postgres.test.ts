import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { applySqlMigrations } from "../src/db/migrate.js";
import { Pool } from "pg";
import { createPostgresDatabase } from "../src/db/database.js";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { BankAdminSchema, BankReviewSchema, QuestionBankSchema } from "@cediah/contracts";
import { registerQuestionBank } from "../src/question-bank.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")(
  "grades accessible questions once per exam and account",
  async () => {
    const db = await createGuidedV2Postgres();
    const runtime = new Pool({ connectionString: db.url, options: "-c role=cediah_runtime" });
    const database = createPostgresDatabase(runtime);
    const app = Fastify();
    const owner = randomUUID(),
      guest = randomUUID(),
      guide = randomUUID();
    registerQuestionBank(
      app,
      runtime,
      async (req) => String(req.headers.actor ?? "") || 401,
      async (req) => req.headers.actor === owner,
      async (req) => req.headers.actor === owner,
      database,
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
      expect((await db.pool.query("select id from bank_items")).rows).toEqual([]);
      expect((await db.pool.query("select * from bank_folders")).rows).toEqual([]);
      // Simulate a paid copy imported before 0052.
      await db.pool.query(
        `insert into bank_items(source_guide,source_title,source_paid,topic,question,archived)
         values($1,'Letras',true,'Tema',$2,false)`,
        [guide, question],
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
      expect(opened.questions[0].topics).toEqual(["Tema"]);
      expect(opened.questions[0].prompt).toBe(question.prompt);
      expect(opened.questions[0]).not.toHaveProperty("correctOptionIndex");
      const { id } = opened;
      expect((await call(guest, { action: "report", id, key })).statusCode).toBe(409);
      expect((await call(owner, { action: "report", id, key })).json()).toEqual({ reported: true });
      expect((await call(owner, { action: "check", id, key, answer: 0 })).json().correctOptionIndex).toBe(0);
      expect((await call(owner, { action: "check", id, key, answer: 1 })).statusCode).toBe(409);
      expect((await call(owner, { action: "finish", id, answers: [1] })).statusCode).toBe(409);
      const payload = { action: "finish", id, answers: [0] };
      expect((await call(guest, payload)).statusCode).toBe(409);
      expect((await call(owner, { ...payload, correct: 9 })).statusCode).toBe(400);
      expect((await call(owner, { action: "mark", id, key, marked: true })).statusCode).toBe(200);
      for (let i = 0; i < 2; i++)
        expect((await call(owner, payload)).json()).toMatchObject({ answered: 1, correct: 1 });
      const detail = { action: "review", id };
      expect((await call(guest, detail)).statusCode).toBe(404);
      const read = async () => BankReviewSchema.parse((await call(owner, detail)).json());
      expect((await read()).items[0]).toMatchObject({ peers: null, choice: 0, correctOptionIndex: 0 });
      const bank = QuestionBankSchema.parse((await call(owner)).json());
      expect(bank.history).toHaveLength(1);
      expect(bank.guides[0]?.questions[0]).toMatchObject({ marked: true, last: true });
      expect((await call(guest)).json().history).toEqual([]);
      const study = (await call(owner, { ...start, mode: "study" })).json();
      expect((await call(owner, { action: "check", id: study.id, key, answer: 1 })).json().correctOptionIndex).toBe(0);
      const actors = Array.from({ length: 11 }, () => randomUUID());
      await db.pool.query(
        "insert into auth_users(id,email,name) select x,x::text||'@example.test','Test' from unnest($1::uuid[]) x",
        [actors],
      );
      await db.pool.query("update content_items set requires_subscription=false where id=$1", [guide]);
      async function submit(user: string, choice: number | null) {
        const opened = (await call(user, start)).json();
        if (choice === null) {
          const reveal = { action: "check", id: opened.id, key, answer: null };
          expect((await call(user, reveal)).json()).toEqual({ correctOptionIndex: 0, explanation: "" });
          expect((await call(user, reveal)).statusCode).toBe(200);
          expect((await call(user, { ...reveal, answer: 0 })).statusCode).toBe(409);
          expect((await call(user, { action: "finish", id: opened.id, answers: [0] })).statusCode).toBe(409);
        }
        const send = () => call(user, { action: "finish", id: opened.id, answers: [choice] });
        const [first, second] = await Promise.all([send(), send()]);
        expect(first.statusCode).toBe(200);
        expect(first.json()).toEqual(second.json());
        return first.json();
      }
      await Promise.all(actors.slice(0, 9).map((actor, i) => submit(actor, i < 6 ? 0 : 1)));
      const untouched = (await call(actors[9]!, start)).json();
      const skipped = (await call(actors[9]!, { action: "finish", id: untouched.id, answers: [null] })).json();
      expect(skipped.omitted).toBe(1);
      expect((await read()).items[0]?.peers).toBeNull();
      const revealed = await submit(actors[10]!, null);
      expect(revealed).toMatchObject({ correct: 0, omitted: 0 });
      const revealedReview = (await call(actors[10]!, { action: "review", id: revealed.id })).json();
      expect(revealedReview.items[0]).toMatchObject({ choice: null, correctOptionIndex: 0 });
      expect((await call(actors[10]!)).json().guides[0].questions[0].incorrect).toBe(true);
      await Promise.all([submit(owner, 1), submit(actors[1]!, 1), submit(actors[1]!, 1)]);
      expect((await read()).items[0]?.peers).toBe(60);
      expect((await read()).average).toBe(55);
      expect((await db.pool.query("select count(*) from bank_votes where key=$1", [key])).rows[0].count).toBe("11");
      await db.pool.query("update content_items set catalog_visibility='guided_only' where id=$1", [guide]);
      expect((await call(owner, { ...payload, id: study.id })).statusCode).toBe(409);
      const admin = (actor: string, payload?: object) =>
        app.inject({
          url: "/v1/admin/question-bank",
          method: payload ? "POST" : "GET",
          headers: { actor },
          payload,
        });
      const list = async () => BankAdminSchema.parse((await admin(owner)).json());
      {
        const location = { subject: "Pruebas", topic: "Letras del banco" };
        const folder = { ...location, action: "create" };
        expect((await admin(owner, { ...folder, topic: "" })).statusCode).toBe(200);
        expect((await admin(owner, folder)).statusCode).toBe(200);
        const unit = { subject: location.subject, unit: "Cabeza" };
        expect((await admin(owner, { action: "createUnit", subject: unit.subject, name: unit.unit })).statusCode).toBe(200);
        expect((await admin(owner, { action: "assignUnit", ...unit, topic: location.topic })).statusCode).toBe(200);
        expect((await admin(owner, { action: "removeUnit", ...unit })).statusCode).toBe(409);
        expect((await admin(owner, { action: "renameUnit", ...unit, name: "Letras" })).statusCode).toBe(200);
        const manual = await admin(owner, { ...location, question: { ...question, explanation: "" }, archived: false });
        expect(manual.statusCode, manual.body).toBe(200);
        const created = (await list()).items.find(item => item.topic === location.topic)!;
        const visible = QuestionBankSchema.parse((await call(guest)).json());
        expect(visible.guides.find(g => g.topics.includes(location.topic))?.units).toEqual([{ ...location, unit: "Letras" }]);
        expect(created.question.prompt).toBe(question.prompt);
        expect((await admin(owner, {action: "delete", id: created.id, version: created.version})).statusCode).toBe(200);
        const bank = {
          formato: "koraz-editorial-1",
          materia: "Pruebas",
          lote: "abc",
          preguntas: [
            {
              id: "P001",
              enunciado: "¿Qué letra viene antes de B?",
              dificultad: 2,
              punto_clave: "A precede a B.",
              clave: "A",
              opciones: [..."ABCD"].map((id) => ({ id, texto: id, explicacion: "Justificación " + id })),
            },
          ],
        };
        const cards = {
          formato: "koraz-flashcards-1",
          lote: "abc",
          flashcards: [{ pregunta_id: "P001", anverso: "Primera letra", reverso: "A" }],
        };
        const batch = { action: "import", ...location, bank, cards };
        expect((await admin(owner, { ...batch, cards: { ...cards, lote: "otro" } })).statusCode).toBe(400);
        expect((await admin(owner, batch)).statusCode).toBe(200);
        expect((await admin(owner, batch)).statusCode).toBe(409);
        expect((await admin(owner, { ...location, action: "remove" })).statusCode).toBe(409);
        expect((await admin(owner, { ...location, action: "rename", name: "Iniciales" })).statusCode).toBe(200);
        const catalog = await app.inject({ url: "/v1/admin/question-bank?view=catalog", headers: { actor: owner } });
        expect(catalog.json().folders).toContainEqual({ ...location, topic: "Iniciales", unit: "Letras", count: 1 });
        const group = (await call(guest)).json().guides[0];
        expect(group.questions[0].difficulty).toBe(2);
        const exam = (await call(guest, { ...start, mode: "study", keys: [group.questions[0].key] })).json();
        expect(exam.questions[0]).not.toHaveProperty("card");
        expect(exam.questions[0]).not.toHaveProperty("rationales");
        const feedback = await call(guest, { action: "check", id: exam.id, key: group.questions[0].key, answer: 0 });
        expect(feedback.json().rationales).toEqual(bank.preguntas[0]!.opciones.map((o) => o.explicacion));
        const saveCards = { action: "cards", id: exam.id, deck: "Letras" };
        expect((await call(guest, saveCards)).statusCode).toBe(404);
        expect((await call(guest, { action: "finish", id: exam.id, answers: [0] })).statusCode).toBe(200);
        expect((await call(owner, saveCards)).statusCode).toBe(404);
        const reviewCards = (await call(guest, { action: "review", id: exam.id })).json();
        expect(reviewCards.cards).toBe(1);
        expect(reviewCards.items[0]).toMatchObject({
          difficulty: 2,
          rationales: bank.preguntas[0]!.opciones.map((o) => o.explicacion),
        });
        expect(reviewCards.items[0]).not.toHaveProperty("card");
        const omitted = (await call(guest, { ...start, keys: [group.questions[0].key] })).json();
        await call(guest, { action: "finish", id: omitted.id, answers: [null] });
        const hidden = (await call(guest, { action: "review", id: omitted.id })).json();
        expect(hidden.cards).toBe(0);
        expect(hidden.items[0]).not.toHaveProperty("correctOptionIndex");
        expect(hidden.items[0]).not.toHaveProperty("rationales");
        expect(hidden.items[0]).not.toHaveProperty("card");
        expect((await call(guest, { ...saveCards, id: omitted.id })).json()).toEqual({ added: 0 });
        const added = await Promise.all([call(guest, saveCards), call(guest, saveCards)]);
        expect(added.map((x) => x.json().added).sort()).toEqual([0, 1]);
        expect(
          (await db.pool.query("select deck,front,back from study_flashcards where user_id=$1", [guest])).rows,
        ).toEqual([{ deck: "Letras", front: "Primera letra", back: "A" }]);
        const renamed = { subject: "Letras nuevas", topic: "Iniciales" };
        expect(
          (await admin(owner, { action: "rename", subject: location.subject, topic: "", name: renamed.subject }))
            .statusCode,
        ).toBe(200);
        const nextGroup = (await call(guest)).json().guides[0];
        expect(nextGroup.subjects).toEqual([renamed.subject]);
        const repeated = (await call(guest, { ...start, keys: [nextGroup.questions[0].key] })).json();
        expect((await call(guest, { action: "finish", id: repeated.id, answers: [1] })).statusCode).toBe(200);
        const examReview = (await call(guest, { action: "review", id: repeated.id })).json();
        expect(examReview.decks).toEqual(["Letras"]);
        expect(examReview.items[0].rationales).toEqual(bank.preguntas[0]!.opciones.map((o) => o.explicacion));
        expect((await call(guest, { ...saveCards, id: repeated.id })).json()).toEqual({ added: 0 });
        const row = (await list()).items.find((r) => r.topic === "Iniciales")!;
        expect((await admin(owner, { action: "delete", id: row.id, version: row.version })).statusCode).toBe(200);
        expect((await admin(owner, { ...renamed, action: "remove" })).statusCode).toBe(200);
        expect((await admin(owner, { action: "removeUnit", subject: renamed.subject, unit: "Letras" })).statusCode).toBe(200);
        expect((await admin(owner, { ...renamed, topic: "", action: "remove" })).statusCode).toBe(200);
      }
      const imported = (await list()).items.find((i) => i.question.prompt === question.prompt && !i.archived)!;
      expect(imported.guide).toBe("Letras");
      const edit = {
        id: imported.id,
        version: imported.version,
        topic: "Tema",
        subject: null,
        archived: false,
        question: { ...question, prompt: "Edición independiente", correctOptionIndex: 1 },
      };
      expect((await admin(owner, edit)).statusCode).toBe(200);
      expect(
        (
          await db.pool.query("select content#>>'{quiz,questions,0,prompt}' as prompt from content_items where id=$1", [
            guide,
          ])
        ).rows[0].prompt,
      ).toBe(question.prompt);
      expect((await list()).total).toBe(1);
      await db.pool.query("update content_items set content=$2 where id=$1", [
        guide,
        { quiz: { questions: [{ ...question, id: randomUUID(), prompt: "Nueva pregunta" }] } },
      ]);
      expect((await list()).total).toBe(1);
      expect((await list()).items.find((q) => q.id === edit.id)?.question.prompt).toBe("Edición independiente");
      expect((await read()).items[0]).toMatchObject({ prompt: question.prompt, correctOptionIndex: 0, peers: 60 });
      const item = { question, subject: null, topic: "Letras", archived: false };
      expect((await admin(guest, item)).statusCode).toBe(403);
      expect((await admin(guest)).statusCode).toBe(403);
      expect((await admin(owner, item)).statusCode).toBe(200);
      const saved = (await admin(owner)).json().items.find((x: { guide: string | null }) => !x.guide);
      expect((await call(guest)).json().guides).toHaveLength(1);
      const change = { ...item, id: saved.id, version: saved.version, archived: true };
      expect((await admin(owner, change)).statusCode).toBe(200);
      expect((await admin(owner, change)).statusCode).toBe(409);
      expect((await call(guest)).json().guides).toEqual([]);
      const next = (await list()).items.find((q) => q.id === saved.id)!;
      expect(
        (await admin(owner, { archived: false, items: [{ id: next.id, version: next.version }] })).statusCode,
      ).toBe(200);
      await db.pool.query(
        `insert into bank_items(topic,question,archived)
        select 'Banco '||(x%50),jsonb_set($1::jsonb,'{prompt}',to_jsonb('Ejercicio '||x)),false from generate_series(1,10000) x`,
        [question],
      );
      await db.pool.query("analyze bank_items");
      const search = async (q: string) =>
        BankAdminSchema.parse(
          (await app.inject({ url: "/v1/admin/question-bank?" + q, headers: { actor: owner } })).json(),
        );
      const started = performance.now();
      const page = await search("origin=own&status=active&page=200");
      const loaded = performance.now();
      expect(page.items).toHaveLength(25);
      expect(page.total).toBe(10001);
      expect((await search("q=Ejercicio%209999")).total).toBe(1);
      const searched = performance.now();
      const groups = (await call(guest)).json().guides;
      expect(groups.length).toBeLessThan(60);
      const catalogTime = performance.now();
      const batch = (
        await call(guest, {
          ...start,
          keys: [groups.find((g: { questions: { count: number }[] }) => g.questions[0]!.count > 3).questions[0].key],
          count: 3,
        })
      ).json();
      const result = (await call(guest, { action: "finish", id: batch.id, answers: [1, null, 0] })).json();
      expect(result).toMatchObject({ correct: 1, answered: 3, omitted: 1 });
      const review = BankReviewSchema.parse((await call(guest, { action: "review", id: batch.id })).json());
      expect(review.items.map((i) => i.choice)).toEqual([1, null, 0]);
      expect(review.items.map((i) => i.prompt)).toEqual(batch.questions.map((i: { prompt: string }) => i.prompt));
      const scope = "view=selection&subject=Sin+materia&topic=Banco+1&q=Ejercicio";
      const selection = (await search(scope + "&status=active")).selection!;
      expect(selection).toHaveLength(200);
      const items = selection.map(({ id, version }) => ({ id, version }));
      expect((await admin(owner, { archived: true, items })).statusCode).toBe(200);
      expect((await search(scope + "&status=active")).selection).toEqual([]);
      const archived = (await search(scope + "&status=archive")).selection!;
      expect(archived).toHaveLength(200);
      expect((await admin(owner, { archived: false, items: archived.map(({ id, version }) => ({ id, version })) })).statusCode).toBe(200);
      const current = (await search(scope)).selection!.map(({ id, version }) => ({ id, version }));
      const remove = { action: "delete", items: current };
      expect((await admin(guest, remove)).statusCode).toBe(403);
      expect((await admin(owner, { ...remove, items: [items[0], current[1]] })).statusCode).toBe(409);
      expect((await admin(owner, remove)).statusCode).toBe(200);
      expect((await search("origin=own&status=active")).total).toBe(10001 - items.length);
      await db.pool.query(`
        insert into bank_units values ('A','U');
        insert into bank_folders(subject,topic,unit) values ('A','X','U'),('A','Y','U'),('A','Z',null);
        insert into bank_items(source_subjects,source_topics,topic,question,archived) values
          ('{A,B}','{X,Z}','X','{}',false), ('{A}','{}','Y','{}',true), ('{A}','{X,Z}','X','{}',false);
      `);
      const branch = { action: "removeBranch", subject: "A", unit: "U", topic: null,
        confirmed: [{ topic: "X", count: 2 }, { topic: "Y", count: 1 }] };
      expect((await admin(guest, branch)).statusCode).toBe(403);
      expect((await admin(owner, { ...branch, confirmed: [] })).statusCode).toBe(409);
      const deleted = await admin(owner, branch);
      expect(deleted.statusCode, deleted.body).toBe(200);
      const placements = async () => (await db.pool.query(
        "select subject||topic as label from bank_locations where subject in ('A','B') order by label"
      )).rows.map(r => r.label);
      expect(await placements()).toEqual(["AZ", "AZ", "BX", "BZ"]);
      expect((await admin(owner, { ...branch, unit: null, topic: "Z", confirmed: [{ topic: "Z", count: 2 }] })).statusCode).toBe(200);
      expect(await placements()).toEqual(["BX", "BZ"]);
      console.info(
        "10k page / search / catalog (ms)",
        [loaded - started, searched - loaded, catalogTime - searched].map(Math.round),
      );
    } finally {
      await app.close();
      await database.destroy();
      if (!runtime.ended) await runtime.end();
      await db.close();
    }
  },
  120000,
);

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")(
  "upgrades populated 0047 without republishing paid material or resetting progress",
  async () => {
    const directory = fileURLToPath(new URL("../../../database/migrations/", import.meta.url));
    const old = await mkdtemp(join(tmpdir(), "bank-test-"));
    const db = await createGuidedV2Postgres({ migrate: false });
    try {
      for (const f of await readdir(directory))
        if (f.endsWith(".sql") && f < "0048") await copyFile(join(directory, f), join(old, f));
      await applySqlMigrations(db.pool, old, { legacyContentMode: "empty" });
      const user = randomUUID(),
        guide = randomUUID(),
        id = randomUUID();
      const q = {
        id: randomUUID(),
        memoryVersion: 1,
        optionIds: [randomUUID(), randomUUID()],
        correctOptionIndex: 1,
        explanation: "Por orden",
        options: ["A, B", "C"],
        prompt: "Elige C",
      };
      const src = "/api/guide-images/" + randomUUID();
      await db.pool.query("insert into auth_users(id,email,name) values($1,'a@example.test','A')", [user]);
      await db.pool.query(
        `insert into content_items(id,kind,slug,title,summary,topic,content,author_user_id,status,catalog_visibility,published_at,published_by,requires_subscription)
    values($1,'guide','abc','ABC','Texto','Tema',$2,$3,'published','catalog',now(),$3,true)`,
        [guide, { quiz: { questions: [{ ...q, image: src }] } }, user],
      );
      const own = (
        await db.pool.query(
          `insert into bank_questions(id,subject_id,topic,question,archived)
           select $1,id,'Tema',$2,false from subjects where slug='anatomia' returning question`,
          [id, q],
        )
      ).rows[0].question;
      const hash = (args: unknown[]) => createHash("sha256").update(JSON.stringify(args)).digest("hex");
      const key = hash([guide, q.id, q]),
        other = hash([id, own, null]);
      await db.pool.query("insert into bank_marks values($1,$2)", [user, key]);
      await db.pool.query(
        "insert into question_bank_exams(user_id,id,answered,correct,outcomes) values($1,gen_random_uuid(),2,1,$2)",
        [user, { [key]: true, [other]: false }],
      );
      await applySqlMigrations(db.pool, directory, { legacyContentMode: "empty" });
      await db.pool.query("update subjects set name='Otra materia' where slug='anatomia'");
      expect((await db.pool.query("select subject,topic from bank_locations where id=$1", [id])).rows).toEqual([
        { subject: "Anatomía", topic: "Tema" },
      ]);
      expect((await db.pool.query("select id from bank_questions")).rows).toEqual([{ id }]);
      expect(
        (await db.pool.query("select last from bank_progress p join bank_items b on b.revision=p.key order by last"))
          .rows,
      ).toEqual([{ last: false }, { last: true }]);
      expect(
        (await db.pool.query("select image,question,source_paid from bank_items join bank_marks on key=revision")).rows,
      ).toEqual([{ image: src, question: { ...q, image: src }, source_paid: true }]);
      await db.pool.query("update bank_items set version=version+1,archived=true where source_guide=$1", [guide]);
      await db.pool.query("update content_items set content=content where id=$1", [guide]);
      await db.pool.query("delete from content_items where id=$1", [guide]);
      expect((await db.pool.query("select archived from bank_items where source_guide=$1", [guide])).rows).toEqual([
        { archived: true },
      ]);
      expect((await db.pool.query("select correct,choices from question_bank_exams")).rows).toEqual([
        { correct: 1, choices: null },
      ]);
      expect(
        (
          await db.pool.query(
            "select has_table_privilege('cediah_runtime','bank_items','SELECT') as allowed,has_table_privilege('anon','bank_votes','SELECT') as exposed",
          )
        ).rows[0],
      ).toEqual({ allowed: true, exposed: false });
    } finally {
      await db.close();
      await rm(old, { recursive: true, force: true });
    }
  },
  120000,
);
