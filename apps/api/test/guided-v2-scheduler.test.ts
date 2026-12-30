import { readdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "pg";
import { Kysely, PostgresDialect, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler,
  type CompiledQuery, type DatabaseConnection, type QueryResult } from "kysely";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import { RoutePackageSchema, type RoutePackage } from "@cediah/contracts";
import type { PGlite } from "@electric-sql/pglite";
import type { CediahDatabase } from "../src/db/database.js";
import { createPostgresGuidedV2AttemptService } from "../src/providers/postgres-guided-learning-v2.js";
import { scheduleReviewV2, reviewDueV2, type ReviewResponseV2 } from "../src/guided-learning/v2/scheduler.js";
import { createGuidedV2Database, seedGuidedV2Runtime, v2Id } from "./helpers/guided-v2-db.js";
const start = Date.parse("2026-08-01T12:00:00Z");
const at = (days = 0, hours = 0) => new Date(start + days * 86400000 + hours * 3600000).toISOString();
const base = { objectiveKey: "core", relatedObjectiveKeys: [], required: true, sourceKeys: [],
  equivalenceKey: "family", hints: ["Pista"], use: "learning", prompt: "Pregunta sintética",
  feedback: { explanation: "Feedback sintético", commonError: "Revisar", sourceKeys: [] },
  misconceptionMappings: [], alternativeActivityKey: null };
const choice = (key: string, phase = "retrieve", representation = "text") => ({ ...base,
  key, equivalenceKey: key, phase, representation, kind: "single_choice",
  payload: { options: [{ key: "yes", text: "Sí" }, { key: "no", text: "No" }], correctKey: "yes", distractorFeedback: { no: "No" } } });
const study = (key: string, phase = "learn") => ({ ...base, key, equivalenceKey: key, phase,
  representation: "text", kind: "study", payload: { body: "Texto sintético", focusSpans: [], assetKey: null,
    scaffold: "explanation", videoRange: null } });
function definition(): RoutePackage {
  return RoutePackageSchema.parse({ schemaVersion: "2.0", packageKey: "evidence", revision: 1, locale: "es",
    route: { slug: "evidence-route", title: "Evidencia", summary: "Fixture", topicLabel: "Tema", audience: "Alumno", discipline: "general", coverKey: "heart" },
    policyVersion: "guided-v2.0", sources: [], assets: [],
    objectives: [{ key: "core", title: "Objetivo", unitKey: "unit", verb: "recall", criticality: "core", required: true,
      prerequisiteKeys: [], sourceKeys: [], comparisonGroup: null, misconceptions: [] }],
    units: [{ key: "unit", title: "Unidad", objectiveKeys: ["core"], activityKeys: ["explain", "recall-a", "recall-b", "apply"], support: "full", estimatedMinutes: null }],
    activities: [study("explain"), choice("recall-a"), choice("recall-b"), choice("apply", "apply", "diagram"),
      { ...choice("final"), use: "final" }, { ...choice("retention-seven"), use: "retention7" },
      { ...choice("retention-thirty"), use: "retention30" }, study("remediate", "remediate"), choice("verify"),
      choice("recall-c"), choice("recall-d"), choice("recall-e")],
    assessments: [{ key: "final-test", kind: "final", afterUnitKey: null, objectiveKeys: ["core"], candidateActivityKeys: ["final"],
      thresholdPercent: 80, thresholdRationale: "Umbral sintético documentado para comprobar la política." },
      ...(["retention7", "retention30"] as const).map((kind) => ({ key: kind === "retention7" ? "seven-test" : "thirty-test", kind,
        afterUnitKey: null, objectiveKeys: ["core"], candidateActivityKeys: [kind === "retention7" ? "retention-seven" : "retention-thirty"],
        thresholdPercent: 80, thresholdRationale: "Umbral sintético documentado para comprobar la retención." }))],
    reviewPlan: { objectiveKeys: [] }, editorial: { notes: "", unresolvedIssues: [] } });
}
function databaseFor(pg: PGlite): Kysely<CediahDatabase> {
  const connection: DatabaseConnection = { async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const result = await pg.query<R>(query.sql, [...query.parameters]);
    return { rows: result.rows, numAffectedRows: BigInt(result.affectedRows ?? 0) };
  }, async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> { yield { rows: [] }; } };
  return new Kysely<CediahDatabase>({ dialect: {
    createAdapter: () => new PostgresAdapter(), createIntrospector: (db) => new PostgresIntrospector(db), createQueryCompiler: () => new PostgresQueryCompiler(),
    createDriver: () => ({ acquireConnection: async () => connection, beginTransaction: async () => { await pg.exec("begin"); },
      commitTransaction: async () => { await pg.exec("commit"); }, rollbackTransaction: async () => { await pg.exec("rollback"); },
      destroy: async () => {}, init: async () => {}, releaseConnection: async () => {} }),
  } });
}

const receipt = (n: number, days = 0, changes: Partial<ReviewResponseV2> = {}): ReviewResponseV2 => ({
  responseId: `response-${n}`, sessionId: "session", acceptedAt: at(days), gradingSource: "server",
  score01: 1, assisted: false, selfRating: null, purpose: "learning", phase: "retrieve", valid: true, ...changes,
});

describe("guided v2 pure scheduler", () => {
  it.each([
    {}, { assisted: true }, { score01: .5 },
    { gradingSource: "self" as const, selfRating: "good" as const, score01: null },
  ])("consumes overdue reinforcement without increasing stability (%j)", (changes) => {
    const failed = receipt(1, 0, { score01: 0 });
    const state = scheduleReviewV2(null, failed)!;
    const reviewed = scheduleReviewV2(state, receipt(2, 0, {
      purpose: "review", acceptedAt: at(0, 1 / 6), ...changes,
    }), [failed])!;
    expect(reviewed).toMatchObject({ stage: 0, lapses: 1, lastExtendedAt: null, dueAt: at(1, 1 / 6) });
    expect(reviewDueV2(reviewed, new Date(at(0, 1 / 6))).kind).toBeNull();
  });
  it("caps failed review retries even when each review opens a new attempt", () => {
    const history: ReviewResponseV2[] = [];
    let state = null;
    for (let n = 1; n <= 3; n++) {
      const r = receipt(n, 0, { purpose: "review", sessionId: `review-${n}`,
        score01: 0, acceptedAt: at(0, n / 6) });
      state = scheduleReviewV2(state, r, history)!;
      expect(state.dueAt).toBe(at(n === 3 ? 1 : 0, (n + (n === 3 ? 0 : 1)) / 6));
      history.push(r);
    }
    expect(scheduleReviewV2(state, receipt(4, 2, { purpose: "review", sessionId: "later", score01: 0 }), history)?.dueAt)
      .toBe(at(2, 1 / 6));
  });
  it("P12 extends once per rolling 24h, uses actual acceptance and caps stage at four", () => {
    const first = scheduleReviewV2(null, receipt(1))!;
    expect(first).toMatchObject({ stage: 1, dueAt: at(1), lastExtendedAt: at() });
    const sameDay = scheduleReviewV2(first, receipt(2, 1 - 1 / 86400000))!;
    expect(sameDay).toMatchObject({ stage: 1, dueAt: at(1) });
    const next = scheduleReviewV2(sameDay, receipt(3, 1))!;
    expect(next).toMatchObject({ stage: 2, dueAt: at(4) });
    let state = next;
    for (let n = 4; n <= 7; n++) state = scheduleReviewV2(state, receipt(n, n * 10))!;
    expect(state).toMatchObject({ stage: 4, dueAt: at(100) });
  });

  it("P13 three semantic failures yield 10min/10min/1d; duplicates never add lapses", () => {
    const history: ReviewResponseV2[] = [];
    let state = null;
    for (let n = 1; n <= 3; n++) {
      const r = receipt(n, 0, { score01: 0, acceptedAt: at(0, n) });
      state = scheduleReviewV2(state, r, history)!;
      expect(state.lapses).toBe(n);
      expect(state.dueAt).toBe(at(n === 3 ? 1 : 0, n + (n === 3 ? 0 : 1 / 6)));
      expect(scheduleReviewV2(state, r, history)).toBe(state);
      history.push(r);
    }
    expect(scheduleReviewV2(state, receipt(4, 0, { acceptedAt: at(0, 4) }), history)).toMatchObject({
      stage: 0, lapses: 3, dueAt: at(1, 3), lastExtendedAt: null,
    });
    expect(scheduleReviewV2(state, receipt(5, 2), history)).toMatchObject({ stage: 1, dueAt: at(3) });
  });

  it.each([
    { assisted: true }, { assisted: true, score01: 0 }, { score01: .5 }, { gradingSource: "self" as const, selfRating: "hard" as const },
    { gradingSource: "self" as const, selfRating: "good" as const },
    { gradingSource: "none" as const, score01: null, assisted: true },
  ])("assistance, partial and self-reports only schedule one day (%j)", (changes) => {
    expect(scheduleReviewV2(null, receipt(1, 0, changes))).toMatchObject({ stage: 0, lapses: 0, dueAt: at(1), lastExtendedAt: null });
  });
  it("self again reinforces; changing session resets immediate retries, never stability", () => {
    const r = receipt(1, 0, { gradingSource: "self", selfRating: "again", score01: null });
    const state = scheduleReviewV2(null, r)!;
    expect(state).toMatchObject({ lapses: 1, stage: 0, dueAt: at(0, 1 / 6) });
    const history = [r, { ...r, responseId: "two" }];
    expect(scheduleReviewV2(state, receipt(3, 0, { score01: 0, sessionId: "new" }), history)?.dueAt).toBe(at(0, 1 / 6));
    expect(scheduleReviewV2(state, receipt(4, 0, { assisted: true }), history)?.dueAt).toBe(state.dueAt);
  });
  it.each([{ purpose: "diagnostic" }, { purpose: "preview" }, { valid: false }, { phase: "learn" }, { gradingSource: "none" as const }])(
    "does not create debt for ineligible responses (%j)", (changes) => expect(scheduleReviewV2(null, receipt(1, 0, changes))).toBeNull(),
  );
  it("retention dates use first mastery, late day7 pushes day30, and absence never fails", () => {
    const first = scheduleReviewV2(null, receipt(1), [], at())!;
    expect(first).toMatchObject({ retention7DueAt: at(7), retention30DueAt: at(30) });
    expect(reviewDueV2(first, new Date(at(25)))).toMatchObject({ kind: "retention7", overdueMs: 18 * 86400000 });
    expect(first.lapses).toBe(0);
    const early = scheduleReviewV2(first, receipt(2, 6, { purpose: "retention7" }), [], at())!;
    expect(early.retention7AcceptedAt).toBeNull();
    const late = scheduleReviewV2(first, receipt(3, 28, { purpose: "retention7" }), [], at())!;
    expect(late).toMatchObject({ retention7AcceptedAt: at(28), retention30DueAt: at(35) });
    expect(scheduleReviewV2(late, receipt(4, 30, { purpose: "retention30" }), [], at())?.retention30AcceptedAt).toBeNull();
    expect(scheduleReviewV2(late, receipt(5, 35, { purpose: "retention30" }), [], at())?.retention30AcceptedAt).toBe(at(35));
    expect(reviewDueV2(late, new Date(at(35))).kind).toBe("retention30");
  });
  it("failed retention records the measurement and keeps reinforcement; assisted cannot accept it", () => {
    const first = scheduleReviewV2(null, receipt(1), [], at())!;
    expect(scheduleReviewV2(first, receipt(2, 7, { purpose: "retention7", assisted: true }), [], at())?.retention7AcceptedAt).toBeNull();
    const failed = receipt(3, 7, { purpose: "retention7", score01: 0 });
    const state = scheduleReviewV2(first, failed, [], at())!;
    expect(state).toMatchObject({ retention7AcceptedAt: at(7), dueAt: at(7, 1 / 6), lapses: 1, stage: 0 });
    expect(scheduleReviewV2(state, receipt(4, 7), [failed], at())?.dueAt).toBe(state.dueAt);
  });
  it("UTC is invariant across offsets and daylight-saving boundaries", () => {
    const a = scheduleReviewV2(null, receipt(1, 0, { acceptedAt: "2026-11-01T01:30:00-04:00" }))!;
    const b = scheduleReviewV2(null, receipt(1, 0, { acceptedAt: "2026-11-01T05:30:00Z" }))!;
    expect(a).toEqual(b);
    expect(a.dueAt).toBe("2026-11-02T05:30:00.000Z");
  });
});
