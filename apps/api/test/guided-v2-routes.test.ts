import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as contracts from "@cediah/contracts";
import Fastify from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type CompiledQuery, type DatabaseConnection, type QueryResult } from "kysely";
import { RoutePackageSchema, V2HttpContracts, V2CatalogResponseSchema, V2HomeSnapshotSchema, type IdentityProvider } from "@cediah/contracts";
import type { PGlite } from "@electric-sql/pglite";
import type { CediahDatabase } from "../src/db/database.js";
import { buildApp } from "../src/app.js";
import { createGuidedV2HttpProvider, registerGuidedV2Routes, type GuidedV2Flags } from "../src/guided-learning/v2/routes.js";
import { createGuidedV2Database, seedGuidedV2Runtime, v2Id } from "./helpers/guided-v2-db.js";
import { abdominalCandidate } from "./helpers/abdominal-candidate.js";
import { createLearningContentResolver } from "../src/guided-learning/content-resolver.js";
import { readEnvironment } from "../src/config.js";
import { createGuidedV2DefinitionReader, prepareCachedGuidedV2ActivitySnapshot } from "../src/providers/postgres-guided-learning-v2.js";
import { prepareGuidedV2AttemptSnapshot } from "../src/guided-learning/v2/service.js";

const epoch = Date.parse("2026-09-01T12:00:00Z");
const at = (days = 0, seconds = 0) => new Date(epoch + days * 86400000 + seconds * 1000);
const identity = { getUser: async (request: { authorization?: string }) => request.authorization ? { id: request.authorization.endsWith("other") ? v2Id(2) : v2Id(1) } : null } as unknown as IdentityProvider;
function fixture() {
  const base = { objectiveKey: "core", relatedObjectiveKeys: [], phase: "retrieve", required: true, sourceKeys: ["citation"], representation: "text",
    hints: ["PRIVATE_HINT"], use: "learning", prompt: "Pregunta", feedback: { explanation: "PRIVATE_FEEDBACK", commonError: "PRIVATE_ERROR", sourceKeys: ["citation"] },
    misconceptionMappings: [], alternativeActivityKey: null, kind: "single_choice", payload: { correctKey: "yes", options: [{ key: "yes", text: "Sí" }, { key: "no", text: "No" }], distractorFeedback: { no: "Revisa la relación" } } };
  const choices = ["a", "b", "apply", "final-a", "final-b", "seven", "thirty", "diagnostic"].map((key) => ({ ...base, key, equivalenceKey: key,
    ...(key === "apply" ? { displayTitle: "Aplicación del objetivo" } : key === "diagnostic" ? { displayTitle: "PRIVATE_DIAGNOSTIC_TITLE" } : {}),
    phase: key === "apply" ? "apply" : "retrieve", representation: ["apply", "final-a", "final-b"].includes(key) ? "diagram" : "text",
    use: key.startsWith("final") ? "final" : key === "seven" ? "retention7" : key === "thirty" ? "retention30" : key === "diagnostic" ? "diagnostic" : "learning" }));
  const activities = [{ ...base, key: "learn", equivalenceKey: "learn", phase: "learn", kind: "study", payload: { body: "Explicación", scaffold: "explanation", focusSpans: [], assetKey: null, videoRange: null } }, ...choices];
  return RoutePackageSchema.parse({ schemaVersion: "2.0", packageKey: "http", revision: 1, locale: "es", policyVersion: "guided-v2.0",
    route: { slug: "http-route", title: "Versión fijada", summary: "Fixture", topicLabel: "Tema", audience: "Alumno", discipline: "general", coverKey: "heart" }, sources: [{ key: "citation", kind: "reference", title: "Fuente de la versión fijada", citation: "Referencia sintética, sección 1", locator: { heading: "Sección 1", sectionPath: [], page: 1 }, documentSha256: "a".repeat(64), excerpt: "PRIVATE_SOURCE_FEEDBACK", url: null, verification: "provided", checkedAt: null }], assets: [],
    objectives: [{ key: "core", title: "Objetivo", unitKey: "unit", verb: "recall", criticality: "core", required: true, prerequisiteKeys: [], sourceKeys: [], comparisonGroup: null, misconceptions: [] }],
    units: [{ key: "unit", title: "Unidad", objectiveKeys: ["core"], activityKeys: activities.map((item) => item.key), support: "full", estimatedMinutes: 5 }], activities,
    assessments: [
      { key: "diagnosis", kind: "diagnostic", candidateActivityKeys: ["diagnostic"] },
      { key: "final-test", kind: "final", candidateActivityKeys: ["final-a", "final-b"] },
      { key: "seven-test", kind: "retention7", candidateActivityKeys: ["seven"] },
      { key: "thirty-test", kind: "retention30", candidateActivityKeys: ["thirty"] },
    ].map((item) => ({ ...item, afterUnitKey: null, objectiveKeys: ["core"], thresholdPercent: 80, thresholdRationale: "Umbral sintético documentado para comprobar el flujo HTTP." })),
    reviewPlan: { objectiveKeys: ["core"] }, editorial: { notes: "", unresolvedIssues: [] } });
}
let factReads = 0;
function databaseFor(pg: PGlite) {
  const connection: DatabaseConnection = { async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    if (query.sql.includes("as attempts,") && query.sql.includes("as responses,")) factReads++;
    const result = await pg.query<R>(query.sql, [...query.parameters]); return { rows: result.rows, numAffectedRows: BigInt(result.affectedRows ?? 0) };
  }, async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> { yield { rows: [] }; } };
  return new Kysely<CediahDatabase>({ dialect: { createAdapter: () => new PostgresAdapter(), createIntrospector: (db) => new PostgresIntrospector(db), createQueryCompiler: () => new PostgresQueryCompiler(),
    createDriver: () => ({ acquireConnection: async () => connection, beginTransaction: async () => { await pg.exec("begin"); }, commitTransaction: async () => { await pg.exec("commit"); },
      rollbackTransaction: async () => { await pg.exec("rollback"); }, destroy: async () => {}, init: async () => {}, releaseConnection: async () => {} }) } });
}

describe("diagnostic admission to a selected objective", () => {
  let pg: PGlite, database: Kysely<CediahDatabase>, app: ReturnType<typeof Fastify>;
  let clock = at(), serial = 70000;
  const headers = { authorization: "Bearer learner" };
  const flags = { enabled: true, newEnrollments: true };
  function route() {
    const definition = fixture(), core = definition.objectives[0]!;
    for (const [key, prerequisite] of [["middle", "core"], ["last", "middle"], ["unassessed", "core"], ["uncovered", "unassessed"]]) {
      definition.objectives.push({ ...core, key: key!, title: key!, unitKey: key!, prerequisiteKeys: [prerequisite!] });
      const learn = definition.activities[0]!;
      definition.activities.push({ ...learn, key: `${key}-learn`, objectiveKey: key!, equivalenceKey: `${key}-learn` });
      if (key !== "unassessed") for (const sourceKey of ["a", "b", "apply"]) {
        const source = definition.activities.find(item => item.key === sourceKey)!;
        definition.activities.push({ ...source, key: `${key}-${sourceKey}`, objectiveKey: key!, equivalenceKey: `${key}-${sourceKey}` });
      }
      if (key === "middle") {
        const patch: { op: string; path: string; value: unknown }[] = JSON.parse(readFileSync(new URL(
          "../../../docs/aprendizaje-guiado/plan-maestro/cava-r1.propuesta.patch.json", import.meta.url), "utf8"));
        const answers = patch.find(entry => entry.op === "replace" && entry.path.endsWith("/acceptedAnswers"))!.value;
        definition.activities = definition.activities.map(item => item.key !== "middle-b" ? item : contracts.RouteActivitySchema.parse({
          ...item, kind: "short_answer", prompt: "Sin ayuda: ¿qué venas se unen para formar VCI?",
          payload: { acceptedAnswers: answers, maxChars: 240, modelAnswer: "Venas ilíacas comunes", normalization: "nfkc-lower-space" },
        }));
      }
      definition.units.push({ ...definition.units[0]!, key: key!, title: key!, objectiveKeys: [key!],
        activityKeys: definition.activities.filter(item => item.objectiveKey === key).map(item => item.key) });
    }
    return RoutePackageSchema.parse(definition);
  }
  beforeAll(async () => {
    pg = await createGuidedV2Database(); await seedGuidedV2Runtime(pg);
    await pg.query("update content_items set status='published',catalog_visibility='catalog',published_at=now(),published_by=$2 where id=$1", [v2Id(3), v2Id(1)]);
    await pg.query("update learning_path_versions set definition_v2_json=$1 where id=$2", [JSON.stringify(route()), v2Id(6)]);
    await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,topic_content_id) values($1,'topic','topic',$2)", [v2Id(6), v2Id(3)]);
    await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [v2Id(6), v2Id(1)]);
    database = databaseFor(pg); app = Fastify();
    await registerGuidedV2Routes(app, { flags, identityProvider: identity, provider: createGuidedV2HttpProvider(database, { now: () => clock }) });
  }, 120000);
  beforeEach(async () => {
    clock = at();
    await pg.exec("delete from learning_events; delete from learning_mutation_receipts; delete from learning_v2_review_state; delete from learning_v2_objective_state; delete from learning_v2_activity_state; delete from learning_v2_responses; delete from learning_v2_attempts;");
    const seeded = await pg.query<{ id: string }>("insert into learning_events(user_id,enrollment_id,event_type,semantic_key,payload_json,policy_version,occurred_at,local_date,timezone) values($1,$2,'activity_completed','fixture-balance','{}','guided-v2.0',$3,'2026-09-01','UTC') returning id", [v2Id(1), v2Id(8), clock]);
    await pg.query("insert into learning_rewards(user_id,award_key,reward_kind,xp,event_id,local_date,created_at) values($1,'fixture-balance','activity_recall',80,$2,'2026-09-01',$3)", [v2Id(1), seeded.rows[0]!.id, clock]);
  });
  afterAll(async () => { await app?.close(); await database?.destroy(); await pg?.close(); });
  const get = () => app.inject({ url: `/v2/guided-learning/enrollments/${v2Id(8)}/state`, headers });
  const post = (path: string, payload: unknown, key = v2Id(serial++)) => app.inject({ method: "POST", url: `/v2/guided-learning/${path}`, payload,
    headers: { ...headers, "idempotency-key": key } });
  const begin = (target: { kind: "assessment" | "activity"; key: string; objectiveKey?: string }) => post("attempts", {
    enrollmentId: v2Id(8), clientAttemptId: v2Id(serial++), target, expectedEnrollmentVersion: 1 });
  async function practice(key: string, correct = true, assisted = false) {
    const start = await begin({ kind: "activity", key }); expect(start.statusCode, start.body).toBe(200);
    let attempt = start.json().attempt;
    if (assisted) {
      const helped = await post(`attempts/${attempt.attemptId}/help`, { activityKey: key, kind: "hint", expectedVersion: attempt.rowVersion });
      expect(helped.statusCode, helped.body).toBe(200); attempt = helped.json().attempt;
    }
    const payload = { activityKey: key, answer: key === "learn" ? { kind: "study", acknowledged: true }
      : { kind: "single_choice", optionKey: correct ? "yes" : "no" }, confidence: null, expectedVersion: attempt.rowVersion };
    const requestKey = v2Id(serial++), path = `attempts/${attempt.attemptId}/responses`;
    const result = await post(path, payload, requestKey); expect(result.statusCode, result.body).toBe(200);
    const end = await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: result.json().attempt.rowVersion });
    expect(end.statusCode, end.body).toBe(200);
    return { result, end, path, payload, requestKey };
  }
  it("rebuilds history once for each new response and completion, and refreshes progress on replay", async () => {
    const attempt = (await begin({ kind: "activity", key: "learn" })).json().attempt;
    const url = `attempts/${attempt.attemptId}/responses`;
    const body = { activityKey: "learn", answer: { kind: "study", acknowledged: true }, confidence: null, expectedVersion: attempt.rowVersion };
    const key = v2Id(serial++);
    factReads = 0;
    const response = await post(url, body, key);
    expect(response.statusCode, response.body).toBe(200);
    expect(factReads).toBe(1);
    expect(response.json().state).toEqual((await get()).json().state);
    factReads = 0;
    const completed = await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: response.json().attempt.rowVersion });
    expect(completed.statusCode, completed.body).toBe(200);
    expect(factReads).toBe(1);
    const current = (await get()).json().state;
    expect(completed.json().state).toEqual(current);
    expect((await post(url, body, key)).json().state).toEqual(current);
  });
  it.each([false, true])("requires a fully submitted independent diagnostic and preserves mastery (passed=%s)", async correct => {
    const before = (await get()).json().state;
    expect(before.maintenance.placements.find((item: { objectiveKey: string }) => item.objectiveKey === "last")).toMatchObject({ status: "available", prerequisiteKeys: ["middle", "core"] });
    expect((await begin({ kind: "activity", key: "last-learn" })).statusCode).toBe(409);
    const diagnostic = { kind: "assessment", key: "diagnosis", objectiveKey: "last" } as const;
    const start = await begin(diagnostic);
    expect(start.statusCode, start.body).toBe(200);
    let attempt = start.json().attempt;
    expect(attempt.placement).toMatchObject({ objectiveKey: "last", status: "pending" });
    expect(V2HttpContracts.attemptCreate.response.safeParse(start.json()).success).toBe(true);
    expect((await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: attempt.rowVersion })).statusCode).toBe(409);
    const answeredKeys: string[] = [];
    while (attempt.activeActivity) {
      answeredKeys.push(attempt.activeActivity.key);
      const answer = await post(`attempts/${attempt.attemptId}/responses`, { activityKey: attempt.activeActivity.key,
        answer: attempt.activeActivity.kind === "short_answer"
          ? { kind: "short_answer", text: correct ? "Las venas ilíacas comunes derecha e izquierda" : "Las arterias ilíacas comunes derecha e izquierda" }
          : { kind: "single_choice", optionKey: "yes" }, confidence: null, expectedVersion: attempt.rowVersion });
      expect(answer.statusCode, answer.body).toBe(200);
      expect(answer.json().feedback).toMatchObject({ score01: null, explanation: "" });
      expect(answer.json().state.maintenance.blockers.some((item: { objectiveKey: string }) => item.objectiveKey === "last")).toBe(true);
      attempt = answer.json().attempt;
    }
    expect(answeredKeys).toContain("middle-b");
    expect(answeredKeys).toHaveLength(6);
    expect(new Set(answeredKeys).size).toBe(6);
    const receiptKey = v2Id(serial++), payload = { expectedVersion: attempt.rowVersion };
    const finished = await post(`attempts/${attempt.attemptId}/complete`, payload, receiptKey);
    expect(finished.statusCode, finished.body).toBe(200);
    expect(finished.json().attempt.placement.status).toBe(correct ? "passed" : "reinforce");
    const state = finished.json().state;
    expect(state.motivation.totalXp).toBe(before.motivation.totalXp);
    expect(state.completedActivities).toBe(before.completedActivities);
    expect(state.masteredAt).toBeNull(); expect(state.consolidatedAt).toBeNull();
    expect(state.objectives.every((item: { objectiveScore: number | null }) => item.objectiveScore === null)).toBe(true);
    expect((await pg.query("select activity_key from learning_v2_activity_state where enrollment_id=$1 and state='completed'", [v2Id(8)])).rows).toHaveLength(0);
    expect(state.maintenance.blockers.some((item: { objectiveKey: string }) => item.objectiveKey === "last")).toBe(!correct);
    expect(state.maintenance.blockers.some((item: { objectiveKey: string }) => item.objectiveKey === "middle")).toBe(true);
    expect((await post(`attempts/${attempt.attemptId}/complete`, payload, receiptKey)).statusCode).toBe(200);
    const restarted = Fastify();
    try {
      await registerGuidedV2Routes(restarted, { flags, identityProvider: identity, provider: createGuidedV2HttpProvider(database, { now: () => clock }) });
      const reloaded = await restarted.inject({ url: `/v2/guided-learning/enrollments/${v2Id(8)}/state`, headers });
      expect(reloaded.json().state).toEqual(state);
    } finally { await restarted.close(); }
    expect((await begin({ kind: "activity", key: "last-learn" })).statusCode).toBe(correct ? 200 : 409);
    if (!correct) {
      const retryAt = clock.getTime() + 600_000;
      clock = new Date(retryAt - 1);
      expect((await begin(diagnostic)).statusCode).toBe(409);
      clock = new Date(retryAt);
      const retry = await begin(diagnostic);
      expect(retry.statusCode, retry.body).toBe(200);
      expect(retry.json().attempt.attemptId).not.toBe(attempt.attemptId);
    }
  });
  it("refuses missing diagnostic coverage, foreign objectives and reserved assessments", async () => {
    const offer = (await get()).json().state.maintenance.placements.find((item: { objectiveKey: string }) => item.objectiveKey === "uncovered");
    expect(offer).toMatchObject({ status: "unavailable", missingObjectiveKeys: ["unassessed"] });
    for (const target of [{ kind: "assessment" as const, key: "diagnosis", objectiveKey: "uncovered" },
      { kind: "assessment" as const, key: "diagnosis", objectiveKey: "foreign" },
      { kind: "assessment" as const, key: "final-test", objectiveKey: "last" }]) expect((await begin(target)).statusCode).toBe(409);
    expect((await begin({ kind: "activity", key: "learn", objectiveKey: "last" })).statusCode).toBe(400);
  });
  it("opens the next unit after completion without crediting mastery", async () => {
    let state;
    for (const [index, key] of ["learn", "a", "b", "apply"].entries()) {
      const start = await begin({ kind: "activity", key });
      expect(start.statusCode, start.body).toBe(200);
      const attempt = start.json().attempt;
      const answered = await post(`attempts/${attempt.attemptId}/responses`, { activityKey: key,
        answer: key === "learn" ? { kind: "study", acknowledged: true } : { kind: "single_choice", optionKey: key === "a" ? "no" : "yes" },
        confidence: null, expectedVersion: attempt.rowVersion });
      expect(answered.statusCode, answered.body).toBe(200);
      const ended = await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: answered.json().attempt.rowVersion });
      expect(ended.statusCode, ended.body).toBe(200); state = ended.json().state;
      clock = at(0, index + 1);
    }
    clock = at(0, 604); state = (await get()).json().state;
    expect(state.nextAction).toMatchObject({ kind: "activity", key: "middle-learn" });
    expect(state.nextActionContext).toEqual({ unitKey: "middle", objectiveKey: "middle" });
    expect(state.objectives[0]).toMatchObject({ label: "learning", objectiveScore: 200 / 3 });
  });
  it("requires earned XP on the server before creating a diagnostic", async () => {
    await pg.query("delete from learning_rewards where user_id=$1 and award_key='fixture-balance'", [v2Id(1)]);
    const state = (await get()).json().state;
    expect(state.motivation.totalXp).toBe(0);
    expect(state.maintenance.placements.find((item: { objectiveKey: string }) => item.objectiveKey === "last"))
      .toMatchObject({ status: "xp_required", requiredXp: 40, remainingXp: 40 });
    expect((await begin({ kind: "assessment", key: "diagnosis", objectiveKey: "last" })).statusCode).toBe(409);
  });
  it.each([false, true])("awards more XP for correcting errors and awards each family once per day (previously correct=%s)", async correct => {
    await practice("learn"); await practice("a", correct);
    clock = at(0, 600);
    const repeated = await practice("a");
    const xp = correct ? 2 : 5;
    expect(repeated.result.json().state.motivation.extraToday).toBe(xp);
    expect(repeated.result.json().state.completedActivities).toBe(2);
    const total = repeated.result.json().state.motivation.totalXp;
    expect(total).toBe(85 + xp);
    const replay = await post(repeated.path, repeated.payload, repeated.requestKey);
    expect(replay.statusCode).toBe(200); expect(replay.json().state.motivation.totalXp).toBe(total);
    clock = at(0, 1200);
    const again = await practice("a");
    expect(again.result.json().state.motivation.totalXp).toBe(total);
    expect(again.result.json().attempt.earnedXp ?? 0).toBe(0);
  });
  it("keeps assisted repeats formative and applies the daily XP ceiling", async () => {
    await practice("learn"); await practice("a", false);
    clock = at(0, 600);
    const assisted = await practice("a", true, true);
    expect(assisted.result.json().state.motivation.totalXp).toBe(80);
    expect(assisted.result.json().state.motivation.extraToday).toBe(0);
    await pg.query("update learning_rewards set reward_kind='review_applied',xp=20 where user_id=$1 and award_key='fixture-balance'", [v2Id(1)]);
    clock = at(0, 1200);
    const capped = await practice("a");
    expect(capped.result.json().state.motivation.extraToday).toBe(20);
    expect(capped.result.json().attempt.earnedXp ?? 0).toBe(5);
    expect(capped.result.json().state.motivation.totalXp).toBe(25);
  });
});
describe("T021 actual learner HTTP and persisted services", () => {
  let pg: PGlite, database: Kysely<CediahDatabase>, app: ReturnType<typeof Fastify>;
  let clock = at(), serial = 50000;
  const flags: GuidedV2Flags = { enabled: true, newEnrollments: true };
  beforeAll(async () => {
    pg = await createGuidedV2Database(); await seedGuidedV2Runtime(pg);
    await pg.query("delete from learning_enrollments where id=$1", [v2Id(9)]);
    await pg.query("update content_items set status='published',catalog_visibility='catalog',published_at=now(),published_by=$2 where id=$1", [v2Id(3), v2Id(1)]);
    await pg.query("update learning_path_versions set definition_v2_json=$1 where id=$2", [JSON.stringify(fixture()), v2Id(6)]);
    await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,topic_content_id) values($1,'topic','topic',$2)", [v2Id(6), v2Id(3)]);
    await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [v2Id(6), v2Id(1)]);
    await pg.query("update learning_paths set slug='http-route',published_version_id=$1 where id=$2", [v2Id(6), v2Id(4)]);
    database = databaseFor(pg); app = Fastify();
    await registerGuidedV2Routes(app, { flags, identityProvider: identity, provider: createGuidedV2HttpProvider(database, { now: () => clock }) });
  }, 120000);
  afterAll(async () => { await app?.close(); await database?.destroy(); await pg?.close(); });
  const get = (path: string, actor = "learner") => app.inject({ url: `/v2/guided-learning/${path}`, headers: { authorization: `Bearer ${actor}` } });
  const post = (path: string, payload: unknown, key = v2Id(serial++), actor = "learner") => app.inject({ method: "POST", url: `/v2/guided-learning/${path}`, payload,
    headers: { authorization: `Bearer ${actor}`, "idempotency-key": key } });
  it("returns 401/403 and maintenance reads with no-store when disabled or outside allowlist", async () => {
    const anonymous = await app.inject({ url: `/v2/guided-learning/enrollments/${v2Id(8)}/state` }); expect(anonymous.statusCode).toBe(401);
    flags.enabled = false; const maintained = await get(`enrollments/${v2Id(8)}/state`); expect(maintained.statusCode).toBe(200); expect(maintained.json().state.availability).toBe("maintenance"); flags.enabled = true;
    flags.allowlist = new Set([v2Id(2)]); expect((await get("home")).statusCode).toBe(403); flags.allowlist = undefined;
    flags.newEnrollments = false; expect((await post("enrollments", { pathId: v2Id(4) })).statusCode).toBe(403); flags.newEnrollments = true;
    expect(anonymous.headers["cache-control"]).toBe("private, no-store");
  });
  it("projects a safe path and explicit engine version in catalog/home", async () => {
    const response = await get("paths/http-route"); expect(response.statusCode).toBe(200);
    expect(V2HttpContracts.publicPath.response.parse(response.json()).path.pathVersionId).toBe(v2Id(6));
    expect(response.body).not.toContain("correctKey"); expect(response.body).not.toContain("PRIVATE_FEEDBACK");
    expect(response.json().path.units[0].activities.map((item: { key: string }) => item.key)).toEqual(["learn", "a", "b", "apply"]);
    const activities = response.json().path.units[0].activities;
    expect(activities[1].kind).toEqual(activities[2].kind);
    expect(activities[1]).not.toHaveProperty("displayTitle");
    expect(activities[2]).not.toHaveProperty("displayTitle");
    expect(activities[3].displayTitle).toBe("Aplicación del objetivo");
    expect(response.json().path.units[0].resources[0].title).toBe("Fuente de la versión fijada");
    expect(response.body).not.toMatch(/PRIVATE|final-a|final-b|seven|thirty|prompt|candidateActivityKeys|payload/);
    const catalog = await get("paths?limit=1"); expect(catalog.statusCode).toBe(200);
    expect(V2CatalogResponseSchema.parse(catalog.json()).items[0]!.engineVersion).toBe("guided-v2");
    expect(catalog.json()).not.toHaveProperty("states");
    const withState = await get("paths?limit=1&includeState=true");
    expect(withState.statusCode).toBe(200);
    const page = V2CatalogResponseSchema.parse(withState.json());
    const direct = V2HttpContracts.enrollmentState.response.parse((await get(`enrollments/${v2Id(8)}/state`)).json());
    expect(page.items).toEqual(catalog.json().items);
    expect(page.states).toEqual([direct.state]);
    expect(withState.headers["cache-control"]).toBe("private, no-store");
    expect(withState.body).not.toContain(v2Id(9));
    const home = await get("home"); expect(home.statusCode).toBe(200); V2HomeSnapshotSchema.parse(home.json());
  });
  it("enrollment is pinned, idempotent and has a request receipt", async () => {
    const key = v2Id(serial++), payload = { pathId: v2Id(4) };
    const first = await post("enrollments", payload, key, "other"); expect(first.statusCode).toBe(200);
    expect((await post("enrollments", payload, key, "other")).json()).toEqual(first.json());
    expect((await post("enrollments", { pathId: v2Id(999) }, key, "other")).statusCode).toBe(409);
    expect((await pg.query("select count(*)::int as n from learning_enrollments where user_id=$1", [v2Id(2)])).rows).toEqual([{ n: 1 }]);
  });
  it("T032 exposes maintenance from the authorized version without solutions or read progress", async () => {
    await pg.query("insert into learning_preferences(user_id,timezone) values($1,'America/Caracas')", [v2Id(1)]);
    const before = (await pg.query("select (select count(*) from learning_v2_responses)::int as responses,(select count(*) from learning_events)::int as events,(select count(*) from learning_v2_review_state)::int as reviews")).rows;
    const response = await get(`enrollments/${v2Id(8)}/state`); expect(response.statusCode).toBe(200);
    const state = V2HttpContracts.enrollmentState.response.parse(response.json()).state;
    expect(state.maintenance).toMatchObject({ generatedAt: at().toISOString(), timeZone: "America/Caracas", diagnostic: { status: "pending", assessmentKey: "diagnosis" }, agenda: [], reviewBatch: [] });
    expect(state.maintenance!.gates[0]).toMatchObject({ passed: false, missingCoreKeys: ["core"] });
    expect(state.maintenance!.activities[0]).toMatchObject({ key: "learn", objectiveKey: "core" });
    expect(state.activityProgress).toEqual(["learn", "a", "b", "apply"].map(key => ({ key, status: "pending" })));
    expect(state.nextActionContext).toEqual({ unitKey: "unit", objectiveKey: "core" });
    expect(response.body).not.toMatch(/PRIVATE_|correctKey|candidateActivityKeys|equivalenceKey|rubric|final-a|final-b|seven-test|thirty-test/);
    const after = (await pg.query("select (select count(*) from learning_v2_responses)::int as responses,(select count(*) from learning_events)::int as events,(select count(*) from learning_v2_review_state)::int as reviews")).rows;
    expect(after).toEqual(before);
  });
  it("strict requests reject client scores/extra fields and foreign attempts/enrollments", async () => {
    expect((await post("attempts", { clientAttemptId: v2Id(serial++), enrollmentId: v2Id(8), target: { kind: "activity", key: "learn" }, expectedEnrollmentVersion: 1, score01: 1 })).statusCode).toBe(400);
    expect((await get(`enrollments/${v2Id(8)}/state`, "other")).statusCode).toBe(404);
    expect((await get(`attempts/${v2Id(999)}`)).statusCode).toBe(404);
    expect((await get("home?private=true")).statusCode).toBe(400);
  });
  async function launch(key: string, kind: "activity" | "assessment" = "activity") {
    return post("attempts", { clientAttemptId: v2Id(serial++), enrollmentId: v2Id(8), target: { kind, key }, expectedEnrollmentVersion: 1 });
  }
  it("server availability blocks reserved practice, early final and deferred tests", async () => {
    expect((await launch("final-a")).statusCode).toBe(409);
    expect((await launch("final-test", "assessment")).statusCode).toBe(409);
    expect((await launch("seven-test", "assessment")).statusCode).toBe(409);
  });
  it("resumes one attempt and commits learning/feedback/heartbeat with server versions", async () => {
    const created = await launch("learn"); expect(created.statusCode).toBe(200);
    const manifest = V2HttpContracts.attemptCreate.response.parse(created.json()).attempt;
    expect((await get(`enrollments/${v2Id(8)}/state`)).json().state.nextActionContext).toEqual({ unitKey: "unit", objectiveKey: "core" });
    expect((await get(`attempts/${manifest.attemptId}`)).json()).toEqual(created.json());
    expect((await launch("learn")).statusCode).toBe(409);
    const heartbeat = await post(`attempts/${manifest.attemptId}/heartbeat`, { clientEventId: v2Id(serial++), visible: true, interactionAgeMs: 0 });
    expect(heartbeat.statusCode).toBe(200);
    const answered = await post(`attempts/${manifest.attemptId}/responses`, { activityKey: "learn", answer: { kind: "study", acknowledged: true }, confidence: null, expectedVersion: 1 });
    expect(answered.statusCode).toBe(200); V2HttpContracts.attemptResponse.response.parse(answered.json());
    expect(answered.json().state.maintenance.diagnostic).toEqual({ status: "omitted", assessmentKey: "diagnosis" });
    expect(answered.json().state.maintenance.agenda).toEqual([]);
    expect(answered.json().state.activityProgress).toContainEqual({ key: "learn", status: "completed" });
    expect(answered.json().state.completedActivities).toBe(1);
    expect((await post(`attempts/${manifest.attemptId}/complete`, { expectedVersion: 2 })).statusCode).toBe(200);
    const feedback = { activityKey: "learn", acknowledged: true };
    expect((await post(`attempts/${manifest.attemptId}/feedback-viewed`, feedback)).statusCode).toBe(200);
    expect((await post(`attempts/${manifest.attemptId}/feedback-viewed`, feedback)).statusCode).toBe(200);
    expect((await pg.query("select count(*)::int as n from learning_events where event_type='feedback_viewed'")).rows).toEqual([{ n: 1 }]);
    for (const key of ["a", "b", "apply"]) {
      clock = at(0, serial);
      const started = await launch(key); expect(started.statusCode, started.body).toBe(200);
      const id = started.json().attempt.attemptId as string;
      expect(started.body).not.toContain("PRIVATE_SOURCE_FEEDBACK");
      const response = await post(`attempts/${id}/responses`, { activityKey: key, answer: { kind: "single_choice", optionKey: "yes" }, confidence: "sure", expectedVersion: 1 });
      expect(response.statusCode, response.body).toBe(200); expect(response.json().state.pathVersionId).toBe(v2Id(6));
      expect(response.json().feedback.sources[0]).toMatchObject({ key: "citation", title: "Fuente de la versión fijada", excerpt: "PRIVATE_SOURCE_FEEDBACK", locator: { page: 1 } });
      const reloaded = await get(`attempts/${id}`);
      expect(reloaded.json().attempt.acceptedResponses[0].feedback.sources).toEqual(response.json().feedback.sources);
      expect((await pg.query("select assisted from learning_v2_responses where attempt_id=$1", [id])).rows).toEqual([{ assisted: false }]);
      expect((await post(`attempts/${id}/complete`, { expectedVersion: 2 })).statusCode).toBe(200);
    }
    const state = await get(`enrollments/${v2Id(8)}/state`); expect(state.statusCode).toBe(200);
    expect(state.json().state.objectives[0].label).toBe("mastered"); expect(state.body).not.toContain("evidenceWindow");
    expect(state.json().state.activityProgress).toEqual(["learn", "a", "b", "apply"].map(key => ({ key, status: "completed" })));
  });
  it("selects/fixes one reserved item per objective and exposes correction only on segment submission", async () => {
    const created = await launch("final-test", "assessment"); expect(created.statusCode, created.body).toBe(200);
    const manifest = created.json().attempt;
    const stored = (await pg.query<{ snapshot_json: { orderedKeys: string[]; novelKeys: string[] } }>("select snapshot_json from learning_v2_attempts where id=$1", [manifest.attemptId])).rows[0]!;
    expect(stored.snapshot_json.orderedKeys).toHaveLength(1); expect(stored.snapshot_json.novelKeys).toHaveLength(1);
    expect(created.body).not.toContain("PRIVATE_FEEDBACK");
    expect((await post(`attempts/${manifest.attemptId}/help`, { activityKey: manifest.activeActivity.key, kind: "reveal", expectedVersion: 1 })).statusCode).toBe(409);
    const input = { activityKey: manifest.activeActivity.key, answer: { kind: "single_choice", optionKey: "yes" }, confidence: null, expectedVersion: 1 };
    const response = await post(`attempts/${manifest.attemptId}/responses`, input); expect(response.statusCode, response.body).toBe(200);
    expect(response.json().feedback.explanation).toBe("PRIVATE_FEEDBACK");
    expect((await pg.query("select novel_at_presentation from learning_v2_responses where attempt_id=$1", [manifest.attemptId])).rows).toEqual([{ novel_at_presentation: true }]);
    const completed = await post(`attempts/${manifest.attemptId}/complete`, { expectedVersion: 2 }); expect(completed.statusCode).toBe(200);
    expect(completed.json().state.completedAt).not.toBeNull();
    expect((await launch("seven-test", "assessment")).statusCode).toBe(409);
  });
  it("T032 reports pending absence without a client clock or synthetic lapse", async () => {
    const priorClock = clock;
    clock = at(10);
    const before = (await pg.query("select objective_key,lapses,retention7_accepted_at from learning_v2_review_state where enrollment_id=$1", [v2Id(8)])).rows;
    const pending = await get(`enrollments/${v2Id(8)}/state`); expect(pending.statusCode).toBe(200);
    const current = V2HttpContracts.enrollmentState.response.parse(pending.json()).state;
    const masteredAt = Date.parse(current.objectives[0]!.firstMasteredAt!);
    const sevenDueAt = new Date(masteredAt + 7 * 86400000).toISOString();
    expect(current.nextAction).toMatchObject({ kind: "retention", key: "seven-test" });
    expect(current.maintenance!.agenda[0]!.retention7).toEqual({ dueAt: sevenDueAt, acceptedAt: null, elapsedDays: null });
    expect((await pg.query("select objective_key,lapses,retention7_accepted_at from learning_v2_review_state where enrollment_id=$1", [v2Id(8)])).rows).toEqual(before);
    clock = priorClock;
  });
  it("a later publication never replaces an enrolled version", async () => {
    const route = fixture(); route.route.title = "Versión nueva";
    route.sources[0]!.excerpt = "NEW_VERSION_SOURCE_MUST_NOT_REPLACE_PINNED";
    await pg.query("update learning_path_versions set definition_v2_json=$1 where id=$2", [JSON.stringify(route), v2Id(7)]);
    await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,topic_content_id) values($1,'topic','topic',$2)", [v2Id(7), v2Id(3)]);
    await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [v2Id(7), v2Id(1)]);
    await pg.query("update learning_paths set published_version_id=$1 where id=$2", [v2Id(7), v2Id(4)]);
    const response = await get("paths/http-route"); expect(response.statusCode).toBe(200);
    expect(response.json().path).toMatchObject({ pathVersionId: v2Id(6), title: "Versión fijada" });
    expect((await get(`enrollments/${v2Id(8)}/state`)).json().state.pathVersionId).toBe(v2Id(6));
  });
  it("scheduler eligibility admits actual day7/day30 evaluations on the pinned version", async () => {
    for (const [days, key] of [[9, "seven-test"], [32, "thirty-test"]] as const) {
      clock = at(days);
      const response = await launch(key, "assessment"); expect(response.statusCode, response.body).toBe(200);
      const attempt = response.json().attempt;
      const answer = await post(`attempts/${attempt.attemptId}/responses`, { activityKey: attempt.activeActivity.key,
        answer: { kind: "single_choice", optionKey: "yes" }, confidence: null, expectedVersion: 1 });
      expect(answer.statusCode).toBe(200);
      const receipt = V2HttpContracts.attemptResponse.response.parse(answer.json());
      const measurement = days === 9 ? receipt.state.maintenance!.agenda[0]!.retention7 : receipt.state.maintenance!.agenda[0]!.retention30;
      expect(measurement.acceptedAt).toBe(at(days).toISOString());
      expect(measurement.elapsedDays).toBe((at(days).getTime() - Date.parse(receipt.state.objectives[0]!.firstMasteredAt!)) / 86400000);
      expect(answer.json().feedback.sources[0].excerpt).toBe("PRIVATE_SOURCE_FEEDBACK");
      expect(answer.body).not.toContain("NEW_VERSION_SOURCE_MUST_NOT_REPLACE_PINNED");
      const completed = await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: 2 }); expect(completed.statusCode).toBe(200);
      expect(completed.json().state.pathVersionId).toBe(v2Id(6));
    }
    expect((await get(`enrollments/${v2Id(8)}/state`)).json().state.consolidatedAt).not.toBeNull();
  });
  it("12 reserved objectives keep correction private until each ten-item segment is submitted", async () => {
    const route = fixture(), choice = route.activities.find((item) => item.key === "a")!;
    route.route.slug = "segments";
    route.objectives = Array.from({ length: 12 }, (_, i) => ({ ...route.objectives[0]!, key: `obj-${i}` }));
    route.activities = route.objectives.flatMap((objective) => [
      { ...choice, key: `${objective.key}-learn`, objectiveKey: objective.key, equivalenceKey: `${objective.key}-learn` },
      { ...choice, key: `${objective.key}-final`, objectiveKey: objective.key, equivalenceKey: `${objective.key}-final`, use: "final" as const, representation: "diagram" as const },
    ]);
    route.units[0]!.objectiveKeys = route.objectives.map((item) => item.key); route.units[0]!.activityKeys = route.activities.map((item) => item.key);
    route.assessments = [{ ...route.assessments.find((item) => item.kind === "final")!, objectiveKeys: route.units[0]!.objectiveKeys,
      candidateActivityKeys: route.activities.filter((item) => item.use === "final").map((item) => item.key) }];
    route.reviewPlan.objectiveKeys = route.units[0]!.objectiveKeys;
    await pg.query("insert into learning_paths(id,topic_content_id,slug,title,summary,cover_key,created_by) values($1,$2,'segments','Segments','Fixture','heart',$3)", [v2Id(20), v2Id(3), v2Id(1)]);
    await pg.query("insert into learning_path_versions(id,path_id,version_number,policy_version,policy_json,definition_v2_json) values($1,$2,1,'guided-v2.0','{}',$3)", [v2Id(21), v2Id(20), JSON.stringify(route)]);
    await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,topic_content_id) values($1,'topic','topic',$2)", [v2Id(21), v2Id(3)]);
    await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [v2Id(21), v2Id(1)]);
    await pg.query("update learning_paths set published_version_id=$1 where id=$2", [v2Id(21), v2Id(20)]);
    const enrolled = await post("enrollments", { pathId: v2Id(20) }, undefined, "other"); expect(enrolled.statusCode).toBe(200);
    const enrollmentId = enrolled.json().state.enrollmentId as string;
    const begin = async (key: string, kind: "activity" | "assessment") => {
      const result = await post("attempts", { enrollmentId, clientAttemptId: v2Id(serial++), target: { kind, key }, expectedEnrollmentVersion: 1 }, undefined, "other");
      expect(result.statusCode, result.body).toBe(200); return result.json().attempt;
    };
    for (const objective of route.objectives) {
      const key = `${objective.key}-learn`, attempt = await begin(key, "activity");
      expect((await post(`attempts/${attempt.attemptId}/responses`, { activityKey: key, answer: { kind: "single_choice", optionKey: "yes" }, confidence: null, expectedVersion: 1 }, undefined, "other")).statusCode).toBe(200);
      expect((await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: 2 }, undefined, "other")).statusCode).toBe(200);
    }
    clock = new Date(clock.getTime() + 2 * 86400000);
    const dueState = await get(`enrollments/${enrollmentId}/state`, "other"); expect(dueState.statusCode).toBe(200);
    expect(dueState.json().state.dueReviews).toBe(12);
    expect(dueState.json().state.maintenance.reviewBatch).toHaveLength(10);
    expect(new Set(dueState.json().state.maintenance.reviewBatch.map((item: { objectiveKey: string }) => item.objectiveKey)).size).toBe(10);
    const attempt = await begin("final-test", "assessment");
    const frozen = (await pg.query<{ snapshot_json: { assessmentSelection: { selectionHash: string; segments: { items: unknown[] }[] } } }>(
      "select snapshot_json from learning_v2_attempts where id=$1", [attempt.attemptId])).rows[0]!.snapshot_json.assessmentSelection;
    expect(frozen.selectionHash).toMatch(/^[a-f0-9]{64}$/); expect(frozen.segments.map((segment) => segment.items.length)).toEqual([10, 2]);
    let key = attempt.activeActivity.key as string;
    for (let i = 0; i < 12; i++) {
      const response = await post(`attempts/${attempt.attemptId}/responses`, { activityKey: key, answer: { kind: "single_choice", optionKey: "yes" }, confidence: null, expectedVersion: i + 1 }, undefined, "other");
      expect(response.statusCode, response.body).toBe(200);
      const value = V2HttpContracts.attemptResponse.response.parse(response.json());
      expect(value.feedback.explanation).toBe(i === 9 || i === 11 ? "PRIVATE_FEEDBACK" : "");
      if (i < 9) { expect(response.body).not.toContain("PRIVATE_FEEDBACK"); expect(response.body).not.toContain("PRIVATE_SOURCE_FEEDBACK"); }
      if (i === 9) expect(value.attempt.acceptedResponses.filter((item) => item.feedback.explanation)).toHaveLength(10);
      if (i === 9 || i === 11) expect(value.feedback.sources?.[0]?.excerpt).toBe("PRIVATE_SOURCE_FEEDBACK");
      if (i === 10) { expect(value.attempt.acceptedResponses[10]!.feedback.explanation).toBe(""); expect(value.attempt.acceptedResponses[10]!.feedback.sources).toEqual([]); }
      key = value.nextStep?.key ?? "";
    }
    const completed = await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: 13 }, undefined, "other");
    expect(completed.statusCode).toBe(200); expect(completed.json().state.completedActivities).toBe(12);
  }, 30000);
});
describe("review pacing through persisted learner HTTP", () => {
  let pg: PGlite, database: Kysely<CediahDatabase>, app: ReturnType<typeof Fastify>;
  let clock = at(), serial = 900000;
  const flags: GuidedV2Flags = { enabled: true, newEnrollments: true };
  const headers = { authorization: "Bearer learner" };
  const get = () => app.inject({ url: `/v2/guided-learning/enrollments/${v2Id(8)}/state`, headers });
  const post = (path: string, payload: unknown, key = v2Id(serial++)) => app.inject({ method: "POST", url: `/v2/guided-learning/${path}`, payload,
    headers: { ...headers, "idempotency-key": key } });
  beforeAll(async () => {
    pg = await createGuidedV2Database(); await seedGuidedV2Runtime(pg);
    const route = fixture(), base = route.activities.find(item => item.key === "learn")!;
    route.objectives.push({ ...route.objectives[0]!, key: "other", title: "Otra rama", criticality: "supporting", required: false });
    route.units[0]!.objectiveKeys.push("other");
    route.activities.push({ ...base, key: "other-study", equivalenceKey: "other-study", objectiveKey: "other" });
    route.units[0]!.activityKeys.push("other-study");
    const index = route.activities.findIndex(item => item.key === "a");
    route.activities[index] = RoutePackageSchema.shape.activities.element.parse({ ...route.activities[index], kind: "short_answer",
      prompt: "Sin pistas: ¿en qué nivel vertebral aproximado nace la AMI?",
      payload: { acceptedAnswers: ["l3"], maxChars: 240, modelAnswer: "L3", normalization: "nfkc-lower-space" } });
    await pg.query("update content_items set status='published',catalog_visibility='catalog',published_at=now(),published_by=$2 where id=$1", [v2Id(3), v2Id(1)]);
    await pg.query("update learning_path_versions set definition_v2_json=$1 where id=$2", [JSON.stringify(RoutePackageSchema.parse(route)), v2Id(6)]);
    await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,topic_content_id) values($1,'topic','topic',$2)", [v2Id(6), v2Id(3)]);
    await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [v2Id(6), v2Id(1)]);
    await pg.query("update learning_paths set published_version_id=$1 where id=$2", [v2Id(6), v2Id(4)]);
    database = databaseFor(pg); app = Fastify();
    await registerGuidedV2Routes(app, { flags, identityProvider: identity, provider: createGuidedV2HttpProvider(database, { now: () => clock }) });
  }, 120000);
  beforeEach(async () => {
    clock = at();
    await pg.exec("delete from learning_events; delete from learning_mutation_receipts; delete from learning_v2_review_state; delete from learning_v2_objective_state; delete from learning_v2_activity_state; delete from learning_v2_responses; delete from learning_v2_attempts;");
    await answer("learn", "activity");
  });
  afterAll(async () => { await app?.close(); await database?.destroy(); await pg?.close(); });
  async function begin(key: string, kind: "activity" | "review") {
    const current = (await get()).json().state;
    const result = await post("attempts", { enrollmentId: v2Id(8), clientAttemptId: v2Id(serial++), target: { kind, key }, expectedEnrollmentVersion: current.rowVersion });
    expect(result.statusCode, result.body).toBe(200); return result.json().attempt;
  }
  async function answer(key: string, kind: "activity" | "review", correct = true, assisted = false) {
    const attempt = await begin(key, kind);
    let expectedVersion = attempt.rowVersion as number;
    if (assisted) {
      const help = await post(`attempts/${attempt.attemptId}/help`, { activityKey: key, kind: "hint", expectedVersion });
      expect(help.statusCode, help.body).toBe(200); expectedVersion = help.json().attempt.rowVersion;
    }
    const payload = { activityKey: key, answer: key === "learn" ? { kind: "study", acknowledged: true }
      : key === "a" ? { kind: "short_answer", text: correct ? "L3" : "L1" }
      : { kind: "single_choice", optionKey: correct ? "yes" : "no" }, confidence: null, expectedVersion };
    const requestKey = v2Id(serial++), path = `attempts/${attempt.attemptId}/responses`;
    const response = await post(path, payload, requestKey); expect(response.statusCode, response.body).toBe(200);
    const completed = await post(`attempts/${attempt.attemptId}/complete`, { expectedVersion: response.json().attempt.rowVersion });
    expect(completed.statusCode, completed.body).toBe(200);
    return { path, payload, requestKey, response };
  }
  it.each([false, true])("answers overdue reinforcement once, allows new work and survives reload/restart (assisted=%s)", async assisted => {
    await answer("a", "activity", false);
    clock = at(0, 600);
    const pending = (await get()).json().state;
    expect(pending.nextAction).toMatchObject({ kind: "activity", key: "b" });
    expect((await app.inject({ url: "/v2/guided-learning/reviews", headers })).json().routes).toEqual([{ enrollmentId: v2Id(8), count: 1 }]);
    expect(pending.maintenance.reviewBatch).toHaveLength(1);
    const review = await answer("b", "review", true, assisted);
    const state = (await get()).json().state;
    expect(state.dueReviews).toBe(0);
    expect(state.nextAction).toMatchObject({ kind: "activity", key: "apply" });
    expect(state.maintenance.reviewBatch).toEqual([]);
    expect((await app.inject({ url: "/v2/guided-learning/reviews", headers })).json().routes).toEqual([]);
    const stored = (await pg.query("select stage,lapses,last_extended_at,due_at from learning_v2_review_state where enrollment_id=$1", [v2Id(8)])).rows;
    expect(stored).toEqual([{ stage: 0, lapses: 1, last_extended_at: null, due_at: at(1, 600) }]);
    const replay = await post(review.path, review.payload, review.requestKey);
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual({ ...review.response.json(), state });
    const restarted = Fastify();
    try {
      await registerGuidedV2Routes(restarted, { flags, identityProvider: identity, provider: createGuidedV2HttpProvider(database, { now: () => clock }) });
      const reload = await restarted.inject({ url: `/v2/guided-learning/enrollments/${v2Id(8)}/state`, headers });
      expect(reload.statusCode).toBe(200); expect(reload.json().state).toEqual(state);
      expect((await pg.query("select stage,lapses,last_extended_at,due_at from learning_v2_review_state where enrollment_id=$1", [v2Id(8)])).rows).toEqual(stored);
    } finally { await restarted.close(); }
    const activity = await begin("apply", "activity");
    expect(activity.activeActivity.key).toBe("apply");
  });
  it("rotates review questions and stops the retry chain after three failures in separate attempts", async () => {
    await answer("a", "activity");
    const keys: string[] = [];
    for (let n = 0; n < 3; n++) {
      clock = at(1, n * 600);
      const state = (await get()).json().state;
      expect(state.nextAction.kind).toBe("activity");
      const review = state.maintenance.reviewBatch[0];
      keys.push(review.key);
      await answer(review.key, "review", false);
    }
    expect(keys).toEqual(["b", "a", "b"]);
    const state = (await get()).json().state;
    expect(state.dueReviews).toBe(0);
    expect(state.nextAction).toMatchObject({ kind: "activity", key: "apply" });
    expect(state.maintenance.activities).toContainEqual(expect.objectContaining({ key: "other-study" }));
    expect((await pg.query("select stage,lapses,due_at from learning_v2_review_state where enrollment_id=$1", [v2Id(8)])).rows)
      .toEqual([{ stage: 0, lapses: 3, due_at: at(2, 1200) }]);
    expect((await begin("other-study", "activity")).activeActivity.key).toBe("other-study");
  });
});
describe("T021 application registration and same-origin transport", () => {
  it("config defaults are closed and flags are enforced in buildApp", async () => {
    const environment = readEnvironment({ NODE_ENV: "test", GUIDED_LEARNING_ENABLED: "true" });
    expect(environment.guidedLearningV2Enabled).toBe(false); expect(environment.guidedLearningV2NewEnrollments).toBe(false);
    let called = false;
    const app = await buildApp(environment, { identityProvider: identity, guidedLearningV2Provider: { invoke: async () => { called = true; return { status: "not_found" }; } } });
    try {
      expect((await app.inject({ url: "/v2/guided-learning/home", headers: { authorization: "Bearer learner" } })).statusCode).toBe(404); expect(called).toBe(true);
      called = false;
      const denied = await app.inject({ method: "POST", url: "/v2/guided-learning/enrollments", payload: { pathId: v2Id(4) }, headers: { authorization: "Bearer learner", "idempotency-key": v2Id(80000) } });
      expect(denied.statusCode).toBe(503); expect(denied.json()).toEqual({ error: "guided_v2_maintenance" }); expect(called).toBe(false);
    }
    finally { await app.close(); }
  });
  it("executes the new BFF and existing forwarder with real origin checks and cookie/header propagation", async () => {
    // Load the actual Next source with framework/session adapters; no source-string assertions.
    async function load(file: string, imports: Record<string, unknown>): Promise<Record<string, (...args: unknown[]) => Promise<Response>>> {
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      const module = { exports: {} };
      runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
        { module, exports: module.exports, URL, URLSearchParams, Response, Request, require: (name: string) => {
          if (!(name in imports)) throw new Error(`Unexpected BFF dependency ${name}`); return imports[name];
        } });
      return module.exports;
    }
    const origin = await load("../../web/src/lib/request-origin.ts", {});
    const calls: unknown[] = [];
    const next = { NextResponse: { json: Response.json } };
    const forwarder = await load("../../web/src/lib/server/guided-learning-route.ts", { "server-only": {}, "next/server": next,
      "./api-session": { getApiRequestCookie: async () => ({ status: "authenticated", cookie: "session=fixture" }) },
      "./content-api": { getContentApiError: () => "unavailable", requestContentApi: async (input: unknown) => {
        calls.push(input); return { status: 200, body: { accepted: true, rowVersion: 1 } };
      } }, "../request-origin": origin });
    const route = await load("../../web/src/app/api/v2/guided-learning/[...path]/route.ts", { "@cediah/contracts": contracts,
      "next/server": next, "@/lib/server/guided-learning-route": forwarder });
    const url = `https://koraz.test/api/v2/guided-learning/attempts/${v2Id(50)}/heartbeat`;
    const context = { params: Promise.resolve({ path: ["attempts", v2Id(50), "heartbeat"] }) };
    const payload = { clientEventId: v2Id(51), visible: true, interactionAgeMs: 0 };
    const foreign = await route.POST!(new Request(url, { method: "POST", headers: { origin: "https://evil.test" }, body: JSON.stringify(payload) }), context);
    expect(foreign.status).toBe(403); expect(calls).toHaveLength(0);
    const response = await route.POST!(new Request(url, { method: "POST", headers: { origin: "https://koraz.test", "Idempotency-Key": v2Id(52) }, body: JSON.stringify(payload) }), context);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(calls[0]).toMatchObject({ cookie: "session=fixture", path: `/v2/guided-learning/attempts/${v2Id(50)}/heartbeat`,
      headers: { "Idempotency-Key": v2Id(52) }, body: payload });
    const malformed = await route.GET!(new Request(url), { params: Promise.resolve({ path: ["attempts", "invalid"] }) });
    expect(malformed.status).toBe(404); expect(calls).toHaveLength(1);
    const card = { id: v2Id(4), slug: "http-route", title: "Fixture", summary: "", coverKey: "heart", unitCount: 1 };
    const transport = await load("../../web/src/lib/server/guided-learning-api.ts", { "server-only": {}, "@cediah/contracts": contracts, react: { cache: (fn: unknown) => fn },
      "./api-session": { getApiRequestCookie: async () => ({ status: "authenticated", cookie: "session=fixture" }) },
      "./content-api": { requestContentApi: async ({ path }: { path: string }) => ({ status: 200, body: { items: [path.startsWith("/v1/")
        ? { ...card, enrollment: null, estimatedMinutes: 5, topic: { id: v2Id(3), title: "Tema" } }
        : { ...card, engineVersion: "guided-v2", policyVersion: "guided-v2.0", pathVersionId: v2Id(6), enrollmentId: v2Id(8), topicLabel: "Tema", completed: false, mastered: false, consolidated: false }], nextCursor: null } }) } });
    const mixed = await transport.getLearningCatalogByEngine!() as unknown as { status: string; items: { engineVersion: string }[] };
    expect(mixed.status).toBe("ready"); expect(mixed.items).toHaveLength(1); expect(mixed.items[0]!.engineVersion).toBe("guided-v2");
  });
});

describe("T038 bounded immutable definition cache", () => {
  let pg: PGlite, database: Kysely<CediahDatabase>;
  const ids = Array.from({ length: 9 }, (_, index) => v2Id(700 + index));
  beforeAll(async () => {
    pg = await createGuidedV2Database(); await seedGuidedV2Runtime(pg); database = databaseFor(pg);
    for (const [index, id] of ids.entries()) {
      await pg.query("insert into learning_path_versions(id,path_id,version_number,policy_version,definition_v2_json) values($1,$2,$3,'guided-v2.0',$4)",
        [id, v2Id(4), index + 20, JSON.stringify(fixture())]);
      await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [id, v2Id(1)]);
    }
  }, 120000);
  afterAll(async () => { await database?.destroy(); await pg?.close(); });
  it("shares a deeply immutable value within one client, isolates clients, and expires at 60s", async () => {
    let clock = 0;
    const reader = createGuidedV2DefinitionReader(database, { monotonicNow: () => clock });
    const read = () => database.transaction().execute(tx => reader(tx, ids[0]!));
    const first = await read(); expect(first).not.toBeNull();
    expect(Object.isFrozen(first)).toBe(true); expect(Object.isFrozen(first!.activities[0]!.payload)).toBe(true);
    expect(() => { first!.route.title = "mutated"; }).toThrow();
    clock = 59999; expect(await read()).toBe(first);
    clock = 60000; expect(await read()).not.toBe(first);
    const shared = createGuidedV2DefinitionReader(database);
    expect(createGuidedV2DefinitionReader(database)).toBe(shared);
    const anotherClient = databaseFor(pg);
    try {
      const isolated = createGuidedV2DefinitionReader(anotherClient);
      const a = await database.transaction().execute(tx => shared(tx, ids[0]!));
      const b = await anotherClient.transaction().execute(tx => isolated(tx, ids[0]!));
      expect(b).toEqual(a); expect(b).not.toBe(a);
    } finally { await anotherClient.destroy(); }
  });
  it("isolates versions and evicts the least recently used beyond eight entries", async () => {
    const reader = createGuidedV2DefinitionReader(database, { monotonicNow: () => 0 });
    const read = (id: string) => database.transaction().execute(tx => reader(tx, id));
    const values = [];
    for (const id of ids.slice(0, 8)) values.push(await read(id));
    expect(values[0]).not.toBe(values[1]);
    expect(await read(ids[0]!)).toBe(values[0]);
    await read(ids[8]!);
    expect(await read(ids[1]!)).not.toBe(values[1]);
    expect(await read(ids[0]!)).toBe(values[0]);
  });
  it("reuses content-only preparation without sharing mutable snapshot containers or draft hashes", async () => {
    const reader = createGuidedV2DefinitionReader(database);
    const value = await database.transaction().execute(tx => reader(tx, ids[0]!));
    if (!value) throw new Error("published definition missing");
    const target = { kind: "activity" as const, key: value.activities[0]!.key };
    const expected = prepareGuidedV2AttemptSnapshot(value, ids[0]!, target);
    const first = prepareCachedGuidedV2ActivitySnapshot(value, ids[0]!, target)!;
    expect(first).toEqual(expected);
    first.target.key = "changed"; first.activities.pop(); first.orderedKeys.length = 0;
    expect(prepareCachedGuidedV2ActivitySnapshot(value, ids[0]!, target)).toEqual(expected);
    expect(prepareCachedGuidedV2ActivitySnapshot(value, ids[1]!, target)?.pathVersionId).toBe(ids[1]);
    const draft = structuredClone(value);
    const before = prepareCachedGuidedV2ActivitySnapshot(draft, ids[0]!, target);
    draft.route.title = "Edited draft";
    const after = prepareCachedGuidedV2ActivitySnapshot(draft, ids[0]!, target);
    expect(after).toEqual(prepareGuidedV2AttemptSnapshot(draft, ids[0]!, target));
    expect(after?.contentHash).not.toBe(before?.contentHash);
  });
  it("checks deletion/replacement metadata and never caches draft or invalid definitions", async () => {
    const reader = createGuidedV2DefinitionReader(database, { monotonicNow: () => 0 });
    const read = (id: string) => database.transaction().execute(tx => reader(tx, id));
    const before = await read(ids[8]!);
    await pg.exec(`begin; select set_config('cediah.deleting_learning_path_id','${v2Id(4)}',true); delete from learning_path_versions where id='${ids[8]}'; commit;`);
    expect(await read(ids[8]!)).toBeNull();
    const replacement = fixture(); replacement.route.title = "Replacement";
    await pg.query("insert into learning_path_versions(id,path_id,version_number,policy_version,definition_v2_json,edit_version) values($1,$2,28,'guided-v2.0',$3,2)",
      [ids[8], v2Id(4), JSON.stringify(replacement)]);
    const draft = await read(ids[8]!); expect(draft).not.toBe(before); expect(Object.isFrozen(draft)).toBe(false);
    expect(await read(ids[8]!)).not.toBe(draft);
    await pg.query("update learning_path_versions set definition_v2_json=$2 where id=$1", [ids[8], JSON.stringify({ schemaVersion: "2.0" })]);
    expect(await read(ids[8]!)).toBeNull();
    await pg.query("update learning_path_versions set definition_v2_json=$2,status='published',published_at=now(),published_by=$3 where id=$1", [ids[8], JSON.stringify(replacement), v2Id(1)]);
    const published = await read(ids[8]!); expect(published!.route.title).toBe("Replacement"); expect(published).not.toBe(before);
    expect(await read(ids[8]!)).toBe(published);
    await expect(pg.query("update learning_path_versions set edit_version=3 where id=$1", [ids[8]])).rejects.toThrow("immutable");
  });
  it("enforces the aggregate 8 MiB JSON budget and bypasses oversized definitions", async () => {
    const reader = createGuidedV2DefinitionReader(database, { monotonicNow: () => 0 });
    const read = (id: string) => database.transaction().execute(tx => reader(tx, id));
    const large = fixture();
    const study = large.activities.find(item => item.kind === "study")!;
    if (study.kind !== "study") throw new Error("study missing");
    large.activities.push(...Array.from({ length: 450 }, (_, i) => ({ ...study, key: `large-${i}`, equivalenceKey: `large-family-${i}`, payload: { ...study.payload, body: "a".repeat(10000) } })));
    const insert = async (n: number, value: unknown) => {
      const id = v2Id(n);
      await pg.query("insert into learning_path_versions(id,path_id,version_number,policy_version,definition_v2_json) values($1,$2,$3,'guided-v2.0',$4)", [id, v2Id(4), n, JSON.stringify(value)]);
      await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [id, v2Id(1)]);
      return id;
    };
    const one = await insert(800, large), two = await insert(801, large);
    const first = await read(one); expect(await read(one)).toBe(first);
    await read(two); expect(await read(one)).not.toBe(first);
    large.activities.push(...large.activities.slice(-450).map((item, i) => ({ ...item, key: `oversize-${i}`, equivalenceKey: `oversize-family-${i}` })));
    const oversized = await insert(802, large);
    const oversizedValue = await read(oversized); expect(oversizedValue).not.toBeNull(); expect(await read(oversized)).not.toBe(oversizedValue);
  }, 120000);
  it("does not reuse a same-version id from another database", async () => {
    const reader = createGuidedV2DefinitionReader(database);
    const first = await database.transaction().execute(tx => reader(tx, ids[0]!));
    const otherPg = await createGuidedV2Database();
    let otherDatabase: Kysely<CediahDatabase> | undefined;
    try {
      await seedGuidedV2Runtime(otherPg); otherDatabase = databaseFor(otherPg);
      const otherReader = createGuidedV2DefinitionReader(otherDatabase);
      expect(await otherDatabase.transaction().execute(tx => otherReader(tx, ids[0]!))).toBeNull();
      const value = fixture(); value.route.title = "Other database";
      await otherPg.query("insert into learning_path_versions(id,path_id,version_number,policy_version,definition_v2_json) values($1,$2,20,'guided-v2.0',$3)", [ids[0], v2Id(4), JSON.stringify(value)]);
      await otherPg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [ids[0], v2Id(1)]);
      const other = await otherDatabase.transaction().execute(tx => otherReader(tx, ids[0]!));
      expect(other!.route.title).toBe("Other database"); expect(other).not.toEqual(first);
      expect(await database.transaction().execute(tx => reader(tx, ids[0]!))).toBe(first);
    } finally { await otherDatabase?.destroy(); await otherPg.close(); }
  }, 120000);
  it("counts a version once when concurrent cold reads fill the byte budget", async () => {
    const reader = createGuidedV2DefinitionReader(database, { monotonicNow: () => 0 });
    const medium = fixture(), large = fixture();
    for (const [value, count] of [[medium, 225], [large, 450]] as const) {
      const study = value.activities.find(item => item.kind === "study")!;
      if (study.kind !== "study") throw new Error("study missing");
      value.activities.push(...Array.from({ length: count }, (_, i) => ({ ...study,
        key: `concurrent-${i}`, equivalenceKey: `concurrent-family-${i}`,
        payload: { ...study.payload, body: "a".repeat(10000) } })));
    }
    const weight = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
    expect(weight(medium) + weight(large)).toBeLessThan(8 * 1024 * 1024);
    expect(2 * weight(medium) + weight(large)).toBeGreaterThan(8 * 1024 * 1024);
    for (const [id, value] of [[v2Id(803), medium], [v2Id(804), large]] as const) {
      await pg.query("insert into learning_path_versions(id,path_id,version_number,policy_version,definition_v2_json) values($1,$2,$3,'guided-v2.0',$4)", [id, v2Id(4), id === v2Id(803) ? 803 : 804, JSON.stringify(value)]);
      await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [id, v2Id(1)]);
    }
    const cold = await database.transaction().execute(tx => Promise.all([reader(tx, v2Id(803)), reader(tx, v2Id(803))]));
    expect(cold[0]).toBe(cold[1]);
    const read = (id: string) => database.transaction().execute(tx => reader(tx, id));
    const retained = await read(v2Id(803)); expect(cold).toContain(retained);
    const other = await read(v2Id(804));
    expect(await read(v2Id(803))).toBe(retained);
    expect(await read(v2Id(804))).toBe(other);
  }, 120000);
});
it.each([["base", "reinforce"], ["candidate", "passed"]] as const)(
  "replays the audited abdominal admission on the %s package with its own published revision",
  async (edition, expectedPlacement) => {
    const definition = abdominalCandidate()[edition];
    const pg = await createGuidedV2Database();
    const database = databaseFor(pg);
    const app = Fastify();
    try {
      await seedGuidedV2Runtime(pg);
      await pg.query("update content_items set status='published', published_at=now(), published_by=$2 where id=$1", [v2Id(3), v2Id(1)]);
      await pg.query("update learning_path_versions set definition_v2_json=$1 where id=$2", [JSON.stringify(definition), v2Id(6)]);
      await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,topic_content_id) values($1,'topic','topic',$2)", [v2Id(6), v2Id(3)]);
      const resolver = createLearningContentResolver(database);
      for (const source of definition.sources.filter(entry => entry.kind === "guide")) {
        const content = { sections: [{ heading: source.locator.heading ?? source.title, body: source.excerpt }] };
        const inserted = await pg.query<{ id: string }>(`insert into content_items
          (kind,slug,title,summary,topic,content,author_user_id,status,published_at,published_by,catalog_visibility)
          values('guide',$1,$2,$3,'Abdomen',$4,$5,'published',now(),$5,'catalog') returning id`,
        ["fuente-" + source.key, source.title, source.citation, content, v2Id(1)]);
        const revision = await resolver.resolvePublishedRevision({ sourceContentId: inserted.rows[0]!.id, projection: "guide", allowGuidedOnly: false });
        if (revision.status !== "success") throw new Error("Source unavailable: " + source.key);
        await pg.query("insert into learning_v2_bindings(path_version_id,local_key,kind,resource_revision_id,source_content_id,document_sha256) values($1,$2,'source',$3,$4,$5)",
          [v2Id(6), source.key, revision.value.resourceRevisionId, inserted.rows[0]!.id, source.documentSha256]);
      }
      await pg.query("update learning_path_versions set status='published',published_at=now(),published_by=$2 where id=$1", [v2Id(6), v2Id(1)]);
      await registerGuidedV2Routes(app, {
        flags: { enabled: true, newEnrollments: true }, identityProvider: identity, provider: createGuidedV2HttpProvider(database),
      });
      let serial = 10000;
      const post = async (path: string, payload: object, key = v2Id(serial++)) => {
        const response = await app.inject({ method: "POST", url: "/v2/guided-learning/" + path,
          headers: { authorization: "Bearer learner", "idempotency-key": key }, payload });
        expect(response.statusCode, response.body).toBe(200);
        return response.json();
      };
      const state = async () => {
        const response = await app.inject({ url: `/v2/guided-learning/enrollments/${v2Id(8)}/state`, headers: { authorization: "Bearer learner" } });
        expect(response.statusCode, response.body).toBe(200);
        return V2HttpContracts.enrollmentState.response.parse(response.json()).state;
      };
      const before = await state();
      const target = { kind: "assessment", key: "diagnostico", objectiveKey: "retorno-portal" };
      const offer = before.maintenance?.placements?.find(item => item.objectiveKey === target.objectiveKey);
      expect(offer?.status).toBe("xp_required");
      const event = await pg.query<{ id: string }>(`insert into learning_events
        (user_id,enrollment_id,event_type,semantic_key,payload_json,policy_version,occurred_at,local_date,timezone)
        values($1,$2,'activity_completed','saldo-previo','{}','guided-v2.0',now(),current_date,'UTC') returning id`, [v2Id(1), v2Id(8)]);
      await pg.query(`insert into learning_rewards(user_id,award_key,reward_kind,xp,event_id,local_date)
        values($1,'saldo-previo','activity_recall',$2,$3,current_date)`, [v2Id(1), offer!.requiredXp, event.rows[0]!.id]);
      const admitted = await state();
      let { attempt } = V2HttpContracts.attemptCreate.response.parse(await post("attempts", {
        enrollmentId: v2Id(8), clientAttemptId: v2Id(serial++), target, expectedEnrollmentVersion: before.rowVersion,
      }));
      const answered: string[] = [];
      while (attempt.activeActivity) {
        const item = definition.activities.find(activity => activity.key === attempt.activeActivity!.key)!;
        let answer;
        if (item.key === "cava-r1") {
          expect(attempt.activeActivity.hasHint).toBe(false);
          answer = { kind: "short_answer", text: "Las venas ilíacas comunes derecha e izquierda" };
        } else if (item.kind === "match") {
          answer = { kind: "match", pairs: item.payload.correctByPrompt };
        } else if (item.kind === "sequence") {
          answer = { kind: "sequence", orderedKeys: item.payload.acceptedOrders[0] };
        } else {
          throw new Error("Unexpected diagnostic item " + item.key);
        }
        const response = V2HttpContracts.attemptResponse.response.parse(await post(`attempts/${attempt.attemptId}/responses`, {
          activityKey: item.key, answer, expectedVersion: attempt.rowVersion, confidence: null,
        }));
        expect(response.feedback.score01).toBeNull();
        answered.push(item.key);
        attempt = response.attempt;
      }
      expect(answered.sort()).toEqual(["cava-a1", "cava-r1", "cava-r2"]);
      const path = `attempts/${attempt.attemptId}/complete`, key = v2Id(serial++), body = { expectedVersion: attempt.rowVersion };
      const receipt = V2HttpContracts.attemptComplete.response.parse(await post(path, body, key));
      expect(receipt.attempt.placement?.status).toBe(expectedPlacement);
      const graded = receipt.attempt.acceptedResponses.find(response => response.activityKey === "cava-r1");
      const source = definition.sources.find(entry => entry.key === "cava")!;
      expect(graded?.score01).toBe(edition === "base" ? 0 : 1);
      expect(graded?.feedback.sources).toContainEqual(expect.objectContaining({ key: source.key, title: source.title, locator: source.locator }));
      expect((await post(path, body, key)).attempt).toEqual(receipt.attempt);
      const after = await state();
      expect(after.maintenance?.blockers.some(b => b.objectiveKey === target.objectiveKey)).toBe(edition === "base");
      expect(admitted.motivation?.totalXp).toBe(offer!.requiredXp);
      expect(after.motivation?.totalXp).toBe(admitted.motivation!.totalXp);
      expect(after.completedActivities).toBe(before.completedActivities);
      expect(after.masteredAt).toBeNull();
    } finally {
      await app.close();
      await database.destroy();
      await pg.close();
    }
  }, 120000,
);
