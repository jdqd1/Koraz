import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FlashcardChangeSchema, FlashcardCollectionSchema, nextReview } from "@cediah/contracts";
import { registerFlashcards } from "../src/flashcards.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it("graduates from one day to sixteen and resets after a miss", () => {
  expect([0,1,2,3,4,5].map(box => nextReview(box, "remembered").minutes / 1440)).toEqual([1,2,4,8,16,16]);
  expect(nextReview(5, "again")).toEqual({ box: 1, minutes: 10 });
});

it("accepts graded recall and shortens intervals without promoting difficult cards", () => {
  for (const box of [0, 1, 2, 3, 4, 5]) {
    const minutes = nextReview(box, "remembered").minutes;
    expect(nextReview(box, "partial")).toEqual({ box: Math.max(1, box - 1), minutes: minutes / 4 });
    expect(nextReview(box, "hard")).toEqual({ box: Math.max(1, box), minutes: minutes / 2 });
  }
  const review = { action: "review", id: randomUUID(), version: 1, revision: 1 };
  for (const recall of ["again", "partial", "hard", "remembered"])
    expect(FlashcardChangeSchema.parse({ ...review, recall })).toEqual({ ...review, recall });
  expect(FlashcardChangeSchema.safeParse({ ...review, recall: "unknown" }).success).toBe(false);
});

describe.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")("personal collection", () => {
  const owner = randomUUID(), guest = randomUUID(), sourceId = randomUUID(), cardId = randomUUID();
  const app = Fastify();
  let db: Awaited<ReturnType<typeof createGuidedV2Postgres>>;
  let paid = false;
  const call = (payload?: object, actor: string = owner) => app.inject({
    method: payload ? "POST" : "GET", url: "/v1/me/flashcards", payload, headers: { actor },
  });
  const list = async (actor?: string) => FlashcardCollectionSchema.parse((await call(undefined, actor)).json()).cards;

  const status = async (actor = owner) => (await app.inject({
    method: "GET", url: "/v1/me/flashcards?view=status", headers: { actor },
  })).json();

  beforeAll(async () => {
    db = await createGuidedV2Postgres();
    registerFlashcards(app, db.pool, async req => String(req.headers.actor) || 401, async () => paid);
    await db.pool.query("insert into auth_users(id,email,name) values ($1,'study@example.test','A'), ($2,'beta@example.test','B')", [owner, guest]);
  }, 120_000);
  afterAll(async () => { await app.close(); await db?.close(); });

  it("keeps empty personal decks and scopes bulk changes to the owner", async () => {
    const deck = "Prueba";
    const id = randomUUID();
    expect((await call({ action: "createDeck", deck })).statusCode).toBe(200);
    expect((await call()).json().decks).toContain(deck);
    expect((await call(undefined, guest)).json().decks).not.toContain(deck);
    await call({ action: "create", deck, id, front: "Pregunta", back: "Respuesta" });
    expect((await call({ action: "renameDeck", deck, name: "Nuevo" })).statusCode).toBe(200);
    expect(await list()).toContainEqual(expect.objectContaining({ id, deck: "Nuevo", version: 2, addedAt: expect.any(String) }));
    expect((await call({ action: "deleteDeck", deck: "Nuevo", count: 0 })).statusCode).toBe(409);
    expect((await call({ action: "deleteDeck", deck: "Nuevo", count: 1 })).statusCode).toBe(200);
    expect(await list()).toHaveLength(0);
  });

  it("moves or merges owned decks atomically without resetting reviews", async () => {
    const id = randomUUID(), deck = "A", name = "B";
    await call({ action: "create", deck, id, front: "A", back: "B" });
    await call({ action: "review", id, version: 1, revision: 1, recall: "remembered" });
    const [before] = await list();
    const move = { action: "transferDeck", deck, name, count: 1, merge: false };
    await call({ action: "createDeck", deck: name }, guest);
    expect((await call(move)).statusCode).toBe(409);
    await call({ action: "createDeck", deck: name });
    expect((await call({ ...move, name: deck })).statusCode).toBe(400);
    expect((await call({ ...move, count: 2, merge: true })).statusCode).toBe(409);
    expect((await call(move)).statusCode).toBe(200);
    expect((await call()).json().decks).toContain(deck);
    expect((await call({ ...move, deck: name, name: deck, merge: true })).statusCode).toBe(200);
    expect((await call()).json().decks).not.toContain(name);
    expect(await list()).toEqual([{ ...before, version: 4 }]);
    await call({ action: "deleteDeck", deck, count: 1 });
  });

  it("synchronizes review settings by owner and rejects stale writes", async () => {
    const selection = async (actor = owner) => (await app.inject({
      method: "GET", url: "/v1/me/flashcards?view=selection", headers: { actor },
    })).json();
    const initial = { version: 0, excluded: [] };
    expect(await selection()).toEqual(initial);
    const id = randomUUID(), deck = "Anatomía";
    await call({ action: "create", id, deck, front: "Pregunta", back: "Respuesta" });
    const change = { action: "selectDecks", version: 0, excluded: ["personal:" + deck, "routes"] };
    expect((await call({ ...change, userId: guest })).statusCode).toBe(400);
    expect((await call(change, "")).statusCode).toBe(401);
    expect((await Promise.all([call(change), call(change)])).map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await call()).json().selection).toEqual({ version: 1, excluded: change.excluded });
    expect(await selection(guest)).toEqual(initial);
    expect((await status()).nextDueAt).toBeNull();
    await call({ action: "renameDeck", deck, name: "Otro" });
    expect(await selection()).toEqual({ version: 2, excluded: ["personal:Otro", "routes"] });
    expect((await call({ ...change, version: 1 })).statusCode).toBe(409);
    await call({ action: "deleteDeck", deck: "Otro", count: 1 });
    expect(await selection()).toEqual({ version: 3, excluded: ["routes"] });
    expect((await call({ ...change, version: 3, excluded: [] })).json().selection).toEqual({ version: 4, excluded: [] });
    expect((await call(change)).statusCode).toBe(409);
  });

  it("limits collection access to the backend role", async () => {
    const result = await db.pool.query(`select rolname, has_table_privilege(rolname, 'study_flashcards', 'select') as readable,
      has_table_privilege(rolname, 'study_flashcards', 'insert,update,delete') as writable
      from pg_roles where rolname in ('cediah_runtime','anon','authenticated') order by rolname`);
    expect(result.rows).toEqual([
      { rolname: "anon", readable: false, writable: false },
      { rolname: "authenticated", readable: false, writable: false },
      { rolname: "cediah_runtime", readable: true, writable: true },
    ]);
  });

  it("isolates accounts and rejects early, duplicate or stale reviews", async () => {
    const id = randomUUID(), input = { action: "create", id, front: "Concepto", back: "Explicación", deck: "Personal" };
    expect((await call(undefined, "")).statusCode).toBe(401);
    expect((await call({ ...input, userId: guest })).statusCode).toBe(400);
    expect((await call({ ...input, front: " " })).statusCode).toBe(400);
    expect((await call(input)).statusCode).toBe(200);
    const pending = await status();
    expect(pending.nextDueAt <= pending.now).toBe(true);
    expect(await status(guest)).toEqual({ now: expect.any(String), nextDueAt: null });
    expect(await list(guest)).toEqual([]);
    expect((await call({ action: "remove", id, version: 1 }, guest)).statusCode).toBe(409);
    const grade = { action: "review", id, version: 1, revision: 1, recall: "remembered" };
    const results = await Promise.all([call(grade), call(grade)]);
    expect(results.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await call({ ...grade, version: 2 })).statusCode).toBe(409);
    const scheduled = await status();
    expect(scheduled.nextDueAt > scheduled.now).toBe(true);
    expect(await list()).toMatchObject([{ id, version: 2, box: 1 }]);
    expect((await call({ ...input, action: "edit", version: 2, back: "Otra" })).statusCode).toBe(200);
    expect(await list()).toMatchObject([{ back: "Otra", version: 3, box: 0 }]);
    expect((await call({ action: "remove", id, version: 3 })).statusCode).toBe(200);
    expect(await list()).toEqual([]);
  });

  it("imports only explicit cards, deduplicates and rechecks publication, payment and revision", async () => {
    const cards = [{ id: cardId, front: "Frente", back: "Reverso", memoryVersion: 1 },
      { id: randomUUID(), front: "Dos", back: "Segunda", memoryVersion: 1 }];
    await db.pool.query(`insert into content_items(id,kind,slug,title,summary,topic,content,author_user_id,status,catalog_visibility,published_at,published_by,requires_subscription)
      values($1,'guide','mi-guia','Mi guía','Resumen','Tema',$2,$3,'published','catalog',now(),$3,true)`,
    [sourceId, { cards, quiz: { questions: [{ prompt: "No mostrar" }] } }, owner]);
    const catalog = (suffix = "") => app.inject({ method: "GET", headers: { actor: owner },
      url: "/v1/me/flashcards?view=catalog" + suffix });
    const deck = "Catálogo";
    const save = { action: "importGuide", sourceId, deck, create: true, cardIds: [cardId] };
    expect((await catalog()).json()).toEqual([]);
    expect((await call(save)).statusCode).toBe(409);
    paid = true;
    expect((await catalog()).json()).toMatchObject([{ id: sourceId, count: 2 }]);
    expect((await catalog("&sourceId=" + sourceId)).json().cards).toHaveLength(2);
    expect((await call({ ...save, cardIds: [cardId, randomUUID()] })).statusCode).toBe(409);
    expect((await call(save)).json()).toEqual({ affected: 1 });
    const all = { ...save, create: false, cardIds: cards.map(c => c.id) };
    expect((await call(all, guest)).statusCode).toBe(409);
    expect((await call(all)).json()).toEqual({ affected: 1 });
    expect((await call(all)).json()).toEqual({ affected: 0 });
    expect(await list()).toMatchObject([{ deck, catalog: true }, { deck, catalog: true }]);
    paid = false;
    expect(await list()).toHaveLength(0);
    paid = true;
    expect((await call({ action: "deleteDeck", deck, count: 2 })).statusCode).toBe(200);
    paid = false;
    const add = { action: "add", sourceId };
    expect((await call(add)).statusCode).toBe(404);
    paid = true;
    expect((await call({ ...add, cardId })).json()).toEqual({ affected: 1 });
    expect((await call(add)).json()).toEqual({ affected: 1 });
    expect((await call(add)).json()).toEqual({ affected: 0 });
    const rows = await list();
    expect(rows).toHaveLength(2);
    const bySource = (id: string, actor: string = owner) => app.inject({
      method: "GET", url: "/v1/me/flashcards?sourceId=" + id, headers: { actor },
    });
    expect((await bySource(sourceId)).json().cards).toEqual(rows);
    expect((await bySource(sourceId, guest)).json().cards).toEqual([]);
    expect((await bySource(randomUUID())).json().cards).toEqual([]);
    expect((await bySource("bad-id")).statusCode).toBe(400);
    const row = rows.find(c => c.sourceCardId === cardId)!;
    expect(row).toMatchObject({ deck: "Mi guía", front: "Frente", back: "Reverso" });
    const grade = { action: "review", id: row.id, version: 1, revision: 1, recall: "again" };
    expect((await call(grade)).statusCode).toBe(200);
    expect((await call({ action: "edit", version: 2, id: row.id, front: "x", back: "y", deck: "test" })).statusCode).toBe(409);
    paid = false;
    expect(await list()).toEqual([]);
    paid = true;
    await db.pool.query("update content_items set content=$2 where id=$1", [sourceId, { cards: [{ ...cards[0], memoryVersion: 2, back: "Nueva" }] }]);
    expect(await list()).toMatchObject([{ box: 0, revision: 2, back: "Nueva" }]);
    expect((await call({ ...grade, version: 2 })).statusCode).toBe(409);
    await db.pool.query("update content_items set catalog_visibility='guided_only' where id=$1", [sourceId]);
    expect(await list()).toEqual([]);
    expect((await call(add)).statusCode).toBe(404);
  });
});
