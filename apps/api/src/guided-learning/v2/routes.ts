import { routeSequence } from "./selection.js";
import { loadReviewCandidates, filterReviewCandidateOverrides } from "../review-candidates.js";
import type { FastifyInstance } from "fastify";
import type { S3ObjectStorage } from "../../providers/s3-object-storage.js";
import { z } from "zod";
import { sql, type Transaction } from "kysely";
import {
  RoutePackageSchema, V2HttpContracts, V2RouteStateSchema, V2PublicPathSchema, V2AttemptManifestSchema,
  V2CatalogResponseSchema, V2HomeSnapshotSchema, V2PathCardSchema,
  toV2PublicUnits,
  type IdentityProvider, type RoutePackage,
} from "@cediah/contracts";
import type { DatabaseClient, CediahDatabase } from "../../db/database.js";
import { resolveGuidedUser, sendGuidedUserError } from "../http.js";
import { createPostgresGuidedV2AttemptService, createPostgresGuidedV2MetricsService,
  availableVersions, v2ContentAvailable, v2Receipt, v2LockActor, createGuidedV2DefinitionReader, prepareCachedGuidedV2ActivitySnapshot,
  type GuidedV2DefinitionReader } from "../../providers/postgres-guided-learning-v2.js";
import { parseGuidedV2AttemptSnapshot } from "./service.js";
import { hashLearningSnapshot } from "../snapshot-hash.js";
import { guidedV2FeedbackSources } from "./manifests.js";
import { planGuidedV2Upgrade, adoptGuidedV2Upgrade, acceptsUpgradeFact, upgradeEvidenceVersions, readGuidedV2VersionHistory } from "./upgrade.js";

type Tx = Transaction<CediahDatabase>;
type Failure = { status: string };
type Success = { status: "success"; value: unknown };
export type GuidedV2HttpProvider = {
  invoke(name: string, userId: string, params: Record<string, unknown>, body: Record<string, unknown>, key: string): Promise<Failure | Success>;
};
export type GuidedV2Flags = { enabled: boolean; newEnrollments: boolean; allowlist?: ReadonlySet<string> };
type HttpEndpoint = { name: string; method: "GET" | "POST"; path: string;
  params: z.ZodType<Record<string, unknown>>; query: z.ZodType<Record<string, unknown>>;
  body: z.ZodType<Record<string, unknown>>; headers: z.ZodType<Record<string, unknown>>; response: z.ZodType };

const empty = z.strictObject({});
const learnerNames = ["saveCards", "reviewQueue", "publicPath", "enrollmentCreate", "enrollmentState", "attemptCreate", "attemptGet",
  "attemptHelp", "attemptImage", "attemptAlternative", "attemptResponse", "attemptComplete", "attemptHeartbeat", "upgradePreview", "upgradeCommit"] as const;

/** Every endpoint validates its versioned request/response, including failure and flag paths. */
export async function registerGuidedV2Routes(app: FastifyInstance, dependencies: {
  canReadPaid?: (request: import("fastify").FastifyRequest) => Promise<boolean>;
  identityProvider?: IdentityProvider; provider?: GuidedV2HttpProvider; flags: GuidedV2Flags;
}) {
  app.addHook("onError", async (request, reply, error) => {
    if (!request.url.startsWith("/v2/guided-learning/")) return;
    reply.header("Cache-Control", "private, no-store");
    // Preserve the existing origin rejection while giving v2 its specified status.
    if (error.message === "Origin not allowed") error.statusCode = 403;
  });
  const endpoints: HttpEndpoint[] = [...learnerNames.map((name) => ({ name, ...V2HttpContracts[name] })),
    { name: "catalog", method: "GET" as const, path: "/v2/guided-learning/paths", params: empty,
      query: z.strictObject({ limit: z.coerce.number().int().min(1).max(100).default(20), cursor: z.string().uuid().optional(), includeState: z.literal("true").optional() }),
      body: empty, headers: empty, response: V2CatalogResponseSchema },
    { name: "home", method: "GET" as const, path: "/v2/guided-learning/home", params: empty,
      query: empty, body: empty, headers: empty, response: V2HomeSnapshotSchema }];
  endpoints.push({ name: "feedbackViewed", method: "POST", path: "/v2/guided-learning/attempts/:id/feedback-viewed",
    params: V2HttpContracts.attemptGet.params, query: empty,
    body: z.strictObject({ activityKey: V2HttpContracts.attemptResponse.body.shape.activityKey, acknowledged: z.literal(true) }),
    headers: V2HttpContracts.attemptHeartbeat.headers, response: V2HttpContracts.attemptHeartbeat.response });
  for (const endpoint of endpoints) app.route({ method: endpoint.method, url: endpoint.path,
    handler: async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const maintenance = !dependencies.flags.enabled;
      const actor = await resolveGuidedUser(request, dependencies.identityProvider);
      if (actor.kind !== "authenticated") return sendGuidedUserError(actor, reply);
      if (dependencies.flags.allowlist?.size && !dependencies.flags.allowlist.has(actor.user.id)) return reply.status(403).send({ error: "forbidden" });
      const params = endpoint.params.safeParse(request.params), query = endpoint.query.safeParse(request.query);
      const body = endpoint.body.safeParse(request.body ?? {});
      const headers = endpoint.headers.safeParse(endpoint.method === "GET" ? {} : { idempotencyKey: request.headers["idempotency-key"] });
      if (!params.success || !query.success || !body.success || !headers.success) return reply.status(400).send({ error: "invalid_request" });
      if (maintenance && (endpoint.method !== "GET" || endpoint.name === "attemptImage")) return reply.status(503).send({ error: "guided_v2_maintenance" });
      if (endpoint.name === "enrollmentCreate" && !dependencies.flags.newEnrollments) return reply.status(403).send({ error: "new_enrollments_disabled" });
      if (!dependencies.provider) return reply.status(503).send({ error: "learning_unavailable" });
      try {
        const result = await dependencies.provider.invoke(endpoint.name, actor.user.id,
          { ...params.data, ...query.data, maintenance,
            ...(endpoint.name === "reviewQueue" ? { freeOnly: !await dependencies.canReadPaid?.(request) } : {}) }, body.data, endpoint.method === "GET" ? "" : String(request.headers["idempotency-key"]));
        if (result.status !== "success" || !("value" in result)) {
          const status = result.status === "rate_limited" ? 429 : result.status === "not_found" ? 404 : ["forbidden", "access_revoked"].includes(result.status) ? 403
            : ["invalid", "invalid_answer"].includes(result.status) ? 400 : 409;
          return reply.status(status).send({ error: result.status });
        }
        return reply.send(endpoint.response.parse(result.value));
      } catch {
        // Never log request bodies or provider error details containing learner text.
        request.log.error("Guided v2 request failed");
        return reply.status(503).send({ error: "learning_unavailable" });
      }
    } });
}

// An open attempt pins the exercises, but a published rename can be shown immediately.
async function learnerUnits(transaction: Tx, definition: RoutePackage, versionId: string,
  publishedId: string | null, readDefinition?: GuidedV2DefinitionReader) {
  const units = toV2PublicUnits(definition);
  if (!publishedId || publishedId === versionId || !readDefinition) return units;
  const published = await readDefinition(transaction, publishedId);
  if (!published || !await v2ContentAvailable(transaction, publishedId, { pathVersionId: publishedId, definition: published })) return units;
  const latest = new Map(toV2PublicUnits(published).flatMap(unit => unit.activities ?? []).map(item => [item.key, item]));
  for (const unit of units) for (const item of unit.activities ?? []) {
    const match = latest.get(item.key);
    if (match?.kind === item.kind && match.objectiveKey === item.objectiveKey) item.displayTitle = match.displayTitle;
  }
  return units;
}

/** Construct policy input from the enrolled version and server receipts, never browser counters. */
async function loadContext(transaction: Tx, userId: string, enrollmentId: string, at: Date, readOnly = false,
  loaded?: { pathVersionId: string; definition: RoutePackage }, readDefinition?: GuidedV2DefinitionReader) {
  const joined = await transaction.selectFrom("learning_enrollments as enrollment")
    .innerJoin("learning_path_versions as version", "version.id", "enrollment.path_version_id")
    .innerJoin("learning_paths as path", "path.id", "enrollment.path_id")
    .selectAll("enrollment").select(["path.published_version_id as publishedId", "path.archived_at as archivedAt", "version.id as versionId", "version.policy_version as versionPolicy",
      "version.status as versionStatus", "version.edit_version as versionEdit"])
    .select(sql<string>`version.updated_at::text`.as("versionUpdatedAt"))
    .where("enrollment.id", "=", enrollmentId).where("enrollment.user_id", "=", userId)
    .where("version.policy_version", "=", "guided-v2.0").executeTakeFirst();
  if (!joined) return null;
  const { publishedId, archivedAt, versionId, versionPolicy, versionStatus, versionEdit, versionUpdatedAt, ...enrollment } = joined;
  const reuse = loaded?.pathVersionId === enrollment.path_version_id;
  const version = { id: versionId };
  if (enrollment.status !== "active") return null;
  const parsed = reuse ? { success: true as const, data: loaded.definition }
    : readDefinition ? { success: true as const, data: await readDefinition(transaction, version.id,
      { id: versionId, policy_version: versionPolicy, status: versionStatus, edit_version: versionEdit, updatedAt: versionUpdatedAt }) }
      : RoutePackageSchema.safeParse((await transaction.selectFrom("learning_path_versions").select("definition_v2_json")
        .where("id", "=", versionId).executeTakeFirst())?.definition_v2_json);
  if (!parsed.success || !parsed.data || !(await v2ContentAvailable(transaction, version.id, { pathVersionId: version.id, definition: parsed.data }))) return null;
  const definition = parsed.data;
  const versions = await upgradeEvidenceVersions(transaction, enrollmentId, version.id);
  // Read only target keys and dates. Never replay answers or load bank snapshots for progress.
  const { rows } = await sql<{ id: string; key: string; purpose: string; version: string; completed: Date | null }>`
    select distinct on (path_version_id, purpose, snapshot_json #>> '{target,key}', status)
      id, snapshot_json #>> '{target,key}' as key, purpose, path_version_id as version, submitted_at as completed
    from learning_v2_attempts
    where user_id=${userId} and enrollment_id=${enrollmentId} and path_version_id=any(${[...versions.keys()]}::uuid[])
      and (purpose='activity' or (purpose='assessment' and snapshot_json->'placement' is null))
      and (status='completed' or (status='in_progress' and path_version_id=${version.id}))
    order by path_version_id, purpose, snapshot_json #>> '{target,key}', status, submitted_at, started_at desc
  `.execute(transaction);
  const units = await learnerUnits(transaction, definition, version.id, archivedAt ? null : publishedId, readDefinition);
  const { activities, plan } = routeSequence(units);
  const byKey = new Map(activities.map(item => [item.key, item]));
  const done = new Map<string, Date>();
  for (const row of rows) {
    const item = byKey.get(row.key);
    if (row.completed && row.purpose === "activity" && item && acceptsUpgradeFact(versions, row.version, item.objectiveKey)) {
      const prior = done.get(row.key);
      if (!prior || prior > row.completed) done.set(row.key, row.completed);
    }
  }
  const test = definition.assessments.find(item => item.kind === "diagnostic" && item.candidateActivityKeys.length);
  const diagnostic = rows.find(row => row.version === version.id && row.purpose === "assessment" && row.key === test?.key && row.completed);
  const results = diagnostic ? await transaction.selectFrom("learning_v2_responses").select(["objective_key", "score01", "assisted"])
    .where("attempt_id", "=", diagnostic.id).where("user_id", "=", userId).execute() : [];
  const suggestions = definition.objectives.flatMap(({ key, title }) => {
    const answers = results.filter(item => item.objective_key === key);
    return answers.length ? [{ objectiveKey: key, title, known: answers.every(item => item.score01 === 1 && !item.assisted) }] : [];
  });
  const plannedKeys = new Set(plan.map(item => item.key));
  const pending = plan.filter(item => !done.has(item.key));
  // Optional activities unlock as the learner reaches them, without blocking the plan.
  const boundary = pending.length ? activities.indexOf(pending[0]!) : activities.length;
  const available = activities.filter((item, index) => index <= boundary || done.has(item.key));
  const open = rows.find(row => !row.completed && row.purpose === "activity" && available.some(item => item.key === row.key));
  const next = open ? byKey.get(open.key) : pending[0];
  const completedAt = !pending.length && plan.length ? new Date(Math.max(...plan.map(item => done.get(item.key)!.getTime()))).toISOString() : null;
  const state = V2RouteStateSchema.parse({
    engineVersion: "guided-v2", enrollmentId, pathVersionId: version.id, rowVersion: enrollment.row_version,
    completedActivities: plan.length - pending.length, plannedRequiredActivities: plan.length, completedAt,
    versionHistory: await readGuidedV2VersionHistory(transaction, enrollmentId),
    activityProgress: activities.map(item => ({
      key: item.key, status: done.has(item.key) ? "completed" : "pending",
      ...(item.displayTitle && { displayTitle: item.displayTitle }),
      ...(!plannedKeys.has(item.key) && { optional: true }),
    })),
    availability: readOnly ? "maintenance" : "active",
    nextAction: readOnly || !next ? { kind: "none", key: null, reason: readOnly ? "Ruta en mantenimiento" : "Ruta completada" }
      : open ? { kind: "resume", key: open.id, reason: "Continuar actividad" }
      : { kind: "activity", key: next.key, reason: "Siguiente actividad" },
    nextActionContext: { ...(open && { activityKey: open.key }), unitKey: next?.unitKey ?? null, objectiveKey: next?.objectiveKey ?? null },
    // Empty compatibility fields for cached clients and historical receipts.
    dispensedActivities: 0, masteredAt: null, consolidatedAt: null, objectives: [], dueReviews: 0,
    maintenance: { generatedAt: at.toISOString(), timeZone: "UTC",
      diagnostic: { status: diagnostic ? "completed" : test ? "pending" : "unavailable", assessmentKey: diagnostic ? null : test?.key ?? null, suggestions },
      activities: available.map(({ key, objectiveKey }) => ({ key, objectiveKey, reason: "Abrir actividad" })),
      reviewBatch: [], agenda: [], gates: [], blockers: [], remediation: [], exhaustedBanks: [] },
  });
  return { enrollment, version, definition, state, units, done, plan };
}

export function createGuidedV2HttpProvider(database: DatabaseClient, options: { now?: () => Date; assetStorage?: Pick<S3ObjectStorage, "bucket" | "createDownloadUrl"> } = {}): GuidedV2HttpProvider {
  const now = () => options.now?.() ?? new Date();
  const readDefinition = createGuidedV2DefinitionReader(database);
  const context = (transaction: Tx, userId: string, enrollmentId: string, at: Date, readOnly = false,
    loaded?: { pathVersionId: string; definition: RoutePackage }) => loadContext(transaction, userId, enrollmentId, at, readOnly, loaded, readDefinition);
  const locked = <T>(userId: string, read: (transaction: Tx) => Promise<T>) => database.transaction().execute(async (transaction) => {
    if (!(await v2LockActor(transaction, userId))) throw new Error("Guided v2 actor not found");
    return read(transaction);
  });
  // Separate receipts reserve the request budget under the same durable actor lock.
  // They carry no learner text and do not interfere with the mutation's receipt.
  const reserveResponse = (userId: string, attemptId: string, body: Record<string, unknown>, key: string) => locked(userId, async (transaction) => {
    const requestHash = hashLearningSnapshot({ attemptId, body });
    const digest = hashLearningSnapshot({ scope: "v2-response-limit", key, requestHash });
    const rateKey = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`;
    const previous = await transaction.selectFrom("learning_mutation_receipts").select("request_hash")
      .where("user_id", "=", userId).where("idempotency_key", "=", rateKey).executeTakeFirst();
    if (previous?.request_hash === requestHash) return true;
    const cutoff = new Date(now().getTime() - 60000);
    const recent = await transaction.selectFrom("learning_mutation_receipts")
      .select(({ fn }) => fn.countAll<number>().as("count")).where("user_id", "=", userId)
      .where("created_at", ">", cutoff).where(sql<string>`response_json->>'rateLimitV2'`, "=", "response").executeTakeFirstOrThrow();
    if (Number(recent.count) >= 120) return false;
    // A different body consumes budget and retains provider conflict handling.
    if (!previous) await transaction.insertInto("learning_mutation_receipts").values({
      user_id: userId, idempotency_key: rateKey, request_hash: requestHash, created_at: now(),
      response_json: { rateLimitV2: "response" }, http_status: 200,
    }).execute();
    return true;
  });
  const attempts = createPostgresGuidedV2AttemptService(database, { now, assetStorage: options.assetStorage, prepareSnapshot: async (transaction, input) => {
    const current = await context(transaction, input.userId, input.enrollmentId, input.at, false,
      { pathVersionId: input.pathVersionId, definition: input.definition });
    if (!current || input.target.kind === "review") return null;
    if (input.target.kind === "assessment") {
      if (input.target.objectiveKey || current.state.maintenance?.diagnostic.assessmentKey !== input.target.key) return null;
    } else if (!current.state.maintenance?.activities.some(item => item.key === input.target.key)) return null;
    return prepareCachedGuidedV2ActivitySnapshot(input.definition, input.pathVersionId, input.target);
  } });
  const metrics = createPostgresGuidedV2MetricsService(database, { now });
  const projectAttempt = async (manifest: z.infer<typeof V2AttemptManifestSchema>, userId: string) => {
    if (manifest.purpose !== "assessment") return manifest;
    const row = await database.selectFrom("learning_v2_attempts").select(["snapshot_json", "resume_json"])
      .where("id", "=", manifest.attemptId).where("user_id", "=", userId).executeTakeFirst();
    const snapshot = parseGuidedV2AttemptSnapshot(row?.snapshot_json);
    if (!snapshot) return manifest;
    if (snapshot.placement && manifest.status !== "completed") return manifest;
    const version = await database.selectFrom("learning_path_versions").select("definition_v2_json")
      .where("id", "=", manifest.pathVersionId).executeTakeFirst();
    const definition = RoutePackageSchema.safeParse(version?.definition_v2_json);
    const responses = await database.selectFrom("learning_v2_responses").select(["activity_key", "score01", "grading_json"])
      .where("attempt_id", "=", manifest.attemptId).execute();
    const acceptedKeys = new Set(manifest.acceptedResponses.map((item) => item.activityKey));
    return V2AttemptManifestSchema.parse({ ...manifest, acceptedResponses: [...manifest.acceptedResponses]
      .sort((a, b) => snapshot.orderedKeys.indexOf(a.activityKey) - snapshot.orderedKeys.indexOf(b.activityKey)).map((item) => {
      const index = snapshot.orderedKeys.indexOf(item.activityKey);
      const boundary = Math.min(Math.ceil((index + 1) / 10) * 10, snapshot.orderedKeys.length);
      const submitted = snapshot.orderedKeys.slice(Math.floor(index / 10) * 10, boundary).every((key) => acceptedKeys.has(key));
      if (!submitted) return item;
      const response = responses.find((answer) => answer.activity_key === item.activityKey);
      const grading = response?.grading_json;
      const feedback = grading && typeof grading === "object" && !Array.isArray(grading) ? grading.feedback : null;
      return { ...item, score01: response?.score01 ?? null, feedback: feedback && typeof feedback === "object" && !Array.isArray(feedback)
        ? { explanation: typeof feedback.explanation === "string" ? feedback.explanation : "", commonError: typeof feedback.commonError === "string" ? feedback.commonError : "",
          ...(typeof feedback.partialScore01 === "number" ? { partialScore01: feedback.partialScore01 } : {}),
          sources: guidedV2FeedbackSources(snapshot.activities, definition.success ? definition.data.sources : [], item.activityKey) }
        : { explanation: "", commonError: "", sources: [] } };
    }) });
  };
  const state = (userId: string, id: string, maintenance = false, loaded?: { pathVersionId: string; definition: RoutePackage }) => locked(userId, async (transaction) => {
    const current = await context(transaction, userId, id, now(), maintenance, loaded);
    return current ? { status: "success", value: { state: current.state } } : { status: "not_found" };
  });
  const path = (userId: string, slug: string, maintenance = false) => locked(userId, async (transaction) => {
    const row = await transaction.selectFrom("learning_paths as path")
      .leftJoin("learning_enrollments as enrollment", join => join.onRef("enrollment.path_id", "=", "path.id").on("enrollment.user_id", "=", userId))
      .innerJoin("learning_path_versions as version", join => join.on("version.id", "=", sql<string>`coalesce(enrollment.path_version_id, path.published_version_id)`))
      .innerJoin("learning_catalog", "learning_catalog.id", "path.id").select("learning_catalog.location")
      .select(["path.id", "path.slug", "path.archived_at", "path.published_version_id", "enrollment.id as enrollmentId", "enrollment.status as enrollmentStatus",
        "version.id as versionId", "version.policy_version", "version.status", "version.edit_version"])
      .select(sql<string>`version.updated_at::text`.as("updatedAt"))
      .where("path.slug", "=", slug).where("version.policy_version", "=", "guided-v2.0").executeTakeFirst();
    if (!row || (!row.enrollmentId && (maintenance || row.archived_at))) return { status: "not_found" };
    const definition = await readDefinition(transaction, row.versionId, { id: row.versionId,
      policy_version: row.policy_version, status: row.status, edit_version: row.edit_version, updatedAt: row.updatedAt });
    if (!definition || !(await v2ContentAvailable(transaction, row.versionId, { pathVersionId: row.versionId, definition }))) return { status: "not_found" };
    return { status: "success", value: { path: V2PublicPathSchema.parse({ engineVersion: "guided-v2", policyVersion: "guided-v2.0",
      location: row.location, pathId: row.id, pathVersionId: row.versionId, slug: row.slug, title: definition.route.title, summary: definition.route.summary,
      coverKey: definition.route.coverKey, topicLabel: definition.route.topicLabel, access: row.enrollmentId ? row.enrollmentStatus === "active" ? "enrolled" : "revoked" : "available",
      enrollmentId: row.enrollmentId,
      ...(!row.enrollmentId && definition.assessments.some(item => item.kind === "diagnostic") ? { hasDiagnostic: true } : {}),
      ...(row.enrollmentId && !row.archived_at && row.published_version_id && row.published_version_id !== row.versionId
        ? { updateVersionId: row.published_version_id } : {}),
      availability: maintenance ? "maintenance" : "active",
      units: row.enrollmentStatus === "active"
        ? await learnerUnits(transaction, definition, row.versionId, row.archived_at ? null : row.published_version_id, readDefinition)
        : toV2PublicUnits(definition).map(unit => ({ ...unit, flashcards: [] })),
    }) } };
  });
  return { async invoke(name, userId, params, body, key) {
    const maintenance = params.maintenance === true;
    if (name === "reviewQueue") {
      const at = now();
      const candidates = await loadReviewCandidates(database, { userId, now: at, cardsOnly: true, freeOnly: params.freeOnly === true });
      const classicCards = (await filterReviewCandidateOverrides(database, { userId, now: at, candidates })).length;
      return { status: "success", value: { routes: [], ...(classicCards ? { classicCards } : {}) } };
    }
    if (name === "publicPath") return path(userId, String(params.slug), maintenance);
    if (name === "enrollmentState") return state(userId, String(params.id), maintenance);
    if (name === "saveCards") return locked(userId, async transaction => {
      const input = V2HttpContracts.saveCards.body.parse(body);
      const current = await context(transaction, userId, String(params.id), now());
      if (!current || current.version.id !== input.pathVersionId) return { status: "conflict" };
      const selected = new Set(input.unitKeys);
      const cards = current.units.filter(unit => selected.has(unit.key)).flatMap(unit =>
        (unit.flashcards ?? []).map(card => ({ ...card, unit: unit.key, deck: current.definition.route.title + " · " + unit.title })));
      if (!cards.length) return { status: "not_found" };
      const result = await sql`
        insert into study_flashcards(user_id, enrollment_id, unit_key, route_card_id, deck, front, back)
        select ${userId}, ${current.enrollment.id}, unit, id, left(deck,100), front, back
        from jsonb_to_recordset(${JSON.stringify(cards)}::jsonb) as c(unit text, id uuid, deck text, front text, back text)
        on conflict (user_id, enrollment_id, route_card_id) where enrollment_id is not null do nothing
      `.execute(transaction);
      return { status: "success", value: { affected: Number(result.numAffectedRows) } };
    });
    if (name === "enrollmentCreate") {
      return locked(userId, async (transaction) => v2Receipt(transaction, userId, key,
        { method: "POST", route: "/v2/guided-learning/enrollments", body }, async () => {
        const pathId = String(body.pathId);
        const existing = await transaction.selectFrom("learning_enrollments").selectAll().where("user_id", "=", userId).where("path_id", "=", pathId).executeTakeFirst();
        if (existing) {
          const current = await context(transaction, userId, existing.id, now());
          return current ? { status: "success", value: { state: current.state } } : { status: "conflict" };
        }
        const row = await transaction.selectFrom("learning_paths").selectAll().where("id", "=", pathId).where("archived_at", "is", null).executeTakeFirst();
        if (!row?.published_version_id) return { status: "not_found" };
        const version = await transaction.selectFrom("learning_path_versions").selectAll().where("id", "=", row.published_version_id).where("status", "=", "published").where("policy_version", "=", "guided-v2.0").executeTakeFirst();
        if (!version || !(await v2ContentAvailable(transaction, version.id))) return { status: "not_found" };
        const enrollment = await transaction.insertInto("learning_enrollments").values({ user_id: userId, path_id: pathId, path_version_id: version.id }).returning("id").executeTakeFirstOrThrow();
        await transaction.insertInto("learning_enrollment_versions").values({ enrollment_id: enrollment.id, path_id: pathId, path_version_id: version.id }).execute();
        const current = await context(transaction, userId, enrollment.id, now());
        return current ? { status: "success", value: { state: current.state } } : { status: "conflict" };
      }));
    }
    if (name === "catalog" || name === "home") {
      const candidates = (tx: Tx) => tx.selectFrom("learning_paths as path")
        .leftJoin("learning_enrollments as enrollment", join => join.onRef("enrollment.path_id", "=", "path.id").on("enrollment.user_id", "=", userId))
        .innerJoin("learning_path_versions as version", join => join.on("version.id", "=", sql<string>`coalesce(enrollment.path_version_id, path.published_version_id)`))
        .innerJoin("learning_catalog", "learning_catalog.id", "path.id")
        .select(["path.id", "path.slug", "version.id as versionId", "version.definition_v2_json",
          "enrollment.id as enrollmentId", "learning_catalog.location"]).where("path.archived_at", "is", null).where("version.policy_version", "=", "guided-v2.0")
        .orderBy("path.id");
      const cards = [];
      const states = new Map<string, z.infer<typeof V2RouteStateSchema>>();
      let dueReviews = 0;
      const limit = Number(params.limit ?? 20);
      let cursor = String(params.cursor ?? "00000000-0000-0000-0000-000000000000");
      // A revoked resource can hide a candidate. Continue until a visible lookahead or the end.
      while (true) {
        const { rows, definitions, available } = await locked(userId, async tx => {
          const rows = await candidates(tx).where("path.id", ">", cursor).limit(limit + 1).execute();
          const definitions = new Map<string, RoutePackage>();
          for (const row of rows) {
            if (maintenance && !row.enrollmentId) continue;
            const parsed = RoutePackageSchema.safeParse(row.definition_v2_json);
            if (parsed.success) definitions.set(row.versionId, parsed.data);
          }
          return { rows, definitions, available: await availableVersions(tx, definitions) };
        });
        for (const row of rows) {
          const definition = definitions.get(row.versionId);
          if (!definition || !available.has(row.versionId)) continue;
          // One lookahead card establishes the next page without calculating its state.
          if (name === "catalog" && cards.length === limit) return { status: "success", value: {
            items: cards, nextCursor: cards.at(-1)!.id, ...(params.includeState === "true" ? { states: [...states.values()] } : {}),
          } };
          const enrolled = row.enrollmentId ? await state(userId, row.enrollmentId, maintenance) : null;
          const routeState = enrolled && "value" in enrolled && enrolled.value ? V2RouteStateSchema.parse(enrolled.value.state) : null;
          if (routeState && row.enrollmentId) { states.set(row.enrollmentId, routeState); dueReviews += routeState.dueReviews; }
          cards.push(V2PathCardSchema.parse({ engineVersion: "guided-v2", policyVersion: "guided-v2.0", id: row.id, pathVersionId: row.versionId,
            enrollmentId: row.enrollmentId, slug: row.slug, title: definition.route.title, summary: definition.route.summary, coverKey: definition.route.coverKey,
            location: row.location, topicLabel: definition.route.topicLabel, unitCount: definition.units.length,
            activityCount: routeState?.plannedRequiredActivities ?? routeSequence(toV2PublicUnits(definition)).plan.length,
            completed: routeState?.completedAt !== null && !!routeState,
            mastered: routeState?.masteredAt !== null && !!routeState, consolidated: routeState?.consolidatedAt !== null && !!routeState }));
        }
        if (rows.length <= limit) break;
        cursor = rows.at(-1)!.id;
      }
      if (name === "catalog") {
        return { status: "success", value: { items: cards, nextCursor: null, ...(params.includeState === "true" ? { states: [...states.values()] } : {}) } };
      }
      const activePath = cards.find((item) => item.enrollmentId) ?? null;
      const routeState = activePath?.enrollmentId ? states.get(activePath.enrollmentId) : null;
      return { status: "success", value: { engineVersion: "guided-v2", generatedAt: now().toISOString(), activePath,
        dueReviews, nextAction: routeState?.nextAction ?? null } };
    }
    if (name === "attemptCreate") {
      const input = V2HttpContracts.attemptCreate.body.parse(body);
      const result = await attempts.create({ ...input, userId, idempotencyKey: key });
      return result.status === "success" ? { status: "success", value: { attempt: await projectAttempt(result.value, userId) } } : result;
    }
    if (name === "upgradePreview" || name === "upgradeCommit") {
      return locked(userId, async transaction => {
        const id = String(params.id);
        if (name === "upgradePreview") {
          const plan = await planGuidedV2Upgrade(transaction, userId, id);
          if (plan.status !== "success") return plan;
          if (!(await v2ContentAvailable(transaction, plan.target.id))) return { status: "access_revoked" };
          return { status: "success", value: { ...plan.preview, availability: maintenance ? "maintenance" : "active" } };
        }
        const input = V2HttpContracts.upgradeCommit.body.parse(body);
        return v2Receipt(transaction, userId, key, { operation: "upgrade", enrollmentId: id, body: input }, async () => {
          const plan = await planGuidedV2Upgrade(transaction, userId, id, "automatic" in input ? undefined : input.targetVersionId);
          if (plan.status !== "success") return plan;
          if (plan.target.id !== input.targetVersionId) return { status: "version_conflict" };
          if (plan.enrollment.row_version !== input.expectedVersion) return { status: "version_conflict" };
          if (plan.enrollment.status !== "active") return { status: "conflict" };
          if (plan.preview.openAttempt) return { status: "active_attempt" };
          if (!(await v2ContentAvailable(transaction, plan.target.id))) return { status: "access_revoked" };
          await adoptGuidedV2Upgrade(transaction, plan, now());
          const current = await context(transaction, userId, id, now(), false);
          if (!current) throw new Error("Adopted state unavailable");
          return { status: "success", value: { state: current.state } };
        }, async () => {
          const enrollment = await transaction.selectFrom("learning_enrollments").selectAll().where("id", "=", id).where("user_id", "=", userId).executeTakeFirst();
          return !enrollment ? "not_found" : enrollment.path_version_id !== input.targetVersionId ? "conflict"
            : !(await v2ContentAvailable(transaction, input.targetVersionId)) ? "access_revoked" : null;
        });
      });
    }
    const attemptId = String(params.id);
    let loadedDefinition: { pathVersionId: string; definition: RoutePackage } | undefined;
    const owned = await attempts.read({ userId, attemptId, onDefinition: (loaded) => { loadedDefinition = loaded; } });
    if (owned.status !== "success") return owned;
    if (name === "attemptGet") return { status: "success", value: { attempt: await projectAttempt(owned.value, userId) } };
    if (name === "attemptImage") return attempts.image({ userId, attemptId, activityKey: String(params.activityKey), expectedVersion: Number(params.expectedVersion) });
    if (name === "attemptAlternative") {
      const result = await attempts.alternative({ ...V2HttpContracts.attemptAlternative.body.parse(body), userId, attemptId, idempotencyKey: key });
      if (result.status !== "success") return result;
      const current = await state(userId, result.value.enrollmentId);
      return "value" in current ? { status: "success", value: { attempt: await projectAttempt(result.value, userId), ...current.value } } : current;
    }
    if (name === "attemptHelp") {
      const input = V2HttpContracts.attemptHelp.body.parse(body);
      if (input.kind === "reveal") {
        if (owned.value.purpose === "assessment" && owned.value.status !== "completed") return { status: "conflict" };
        const row = await database.selectFrom("learning_v2_attempts").select("resume_json")
          .where("id", "=", attemptId).where("user_id", "=", userId).executeTakeFirst();
        const resume = row?.resume_json;
        const submitted = resume && typeof resume === "object" && !Array.isArray(resume) ? resume.submittedTextByActivity : null;
        const submittedText = submitted && typeof submitted === "object" && !Array.isArray(submitted) ? submitted[input.activityKey] : null;
        const hasSubmittedText = typeof submittedText === "string" && submittedText.trim().length > 0;
        if (!hasSubmittedText && !owned.value.acceptedResponses.some((item) => item.activityKey === input.activityKey)
          && owned.value.status !== "abandoned") return { status: "conflict" };
      }
      const result = await attempts.help({ ...input, userId, attemptId, idempotencyKey: key });
      return result.status === "success" ? { status: "success", value: { ...result.value, attempt: await projectAttempt(result.value.attempt, userId) } } : result;
    }
    if (name === "attemptResponse" || name === "attemptComplete") {
      if (name === "attemptResponse" && !(await reserveResponse(userId, attemptId, body, key))) return { status: "rate_limited" };
      // The actor lock covers the fresh evidence and its projection. Replays and
      // partial answers still reload current progress, never a receipt's old state.
      let projected: z.infer<typeof V2RouteStateSchema> | undefined;
      const rebuildWithState = async (transaction: Tx, enrollmentId: string,
        definition: { pathVersionId: string; definition: RoutePackage }, at: Date) => {
        const current = await context(transaction, userId, enrollmentId, at, false, definition);
        if (!current || current.version.id !== definition.pathVersionId) throw new Error("Enrollment changed during mutation");
        projected = current.state;
        if (name === "attemptComplete" && owned.value.purpose === "activity") {
          const key = await transaction.selectFrom("learning_v2_attempts").select(sql<string>`snapshot_json #>> '{target,key}'`.as("target"))
            .where("id", "=", attemptId).executeTakeFirstOrThrow();
          const unit = current.units.find(item => item.activities?.some(activity => activity.key === key.target));
          const eligible = projected.completedAt ? current.units : unit && current.plan.filter(a => a.unitKey === unit.key).every(a => current.done.has(a.key)) ? [unit] : [];
          if (!eligible.some(item => item.flashcards?.length)) return;
          const saved = await sql<{ id: string }>`select route_card_id as id from study_flashcards
            where user_id=${userId} and enrollment_id=${enrollmentId}`.execute(transaction);
          const ids = new Set(saved.rows.map(item => item.id));
          const unitKeys = eligible.filter(item => item.flashcards?.some(card => !ids.has(card.id))).map(item => item.key);
          if (unitKeys.length) projected.cardOffer = { unitKeys, title: projected.completedAt ? "Ruta completada" : "Unidad completada" };
        }
      };
      const mutation = { userId, attemptId, idempotencyKey: key, definition: loadedDefinition, rebuildWithState };
      const result = name === "attemptResponse"
        ? await attempts.respond({ ...V2HttpContracts.attemptResponse.body.parse(body), ...mutation })
        : await attempts.complete({ ...V2HttpContracts.attemptComplete.body.parse(body), ...mutation });
      if (result.status !== "success") return result;
      const manifest = await projectAttempt("attempt" in result.value ? result.value.attempt : result.value, userId);
      const current = projected ? { value: { state: projected } }
        : await state(userId, manifest.enrollmentId, false, loadedDefinition);
      if (!("value" in current)) return current;
      const feedback = "feedback" in result.value ? result.value.feedback : null;
      return { status: "success", value: name === "attemptComplete" ? { attempt: manifest, ...current.value }
        : { accepted: "accepted" in result.value && result.value.accepted, attempt: manifest, ...current.value, nextStep: manifest.activeActivity,
          feedback: manifest.purpose === "assessment" ? (() => {
            const response = manifest.acceptedResponses.find((item) => item.activityKey === body.activityKey);
            return response ? { ...response.feedback, score01: response.score01 } : { explanation: "", commonError: "", score01: null };
          })() : feedback ? { ...feedback, sources: manifest.acceptedResponses.find(item => item.activityKey === body.activityKey)?.feedback.sources ?? [] } : feedback } };
    }
    if (name === "attemptHeartbeat") {
      const input = V2HttpContracts.attemptHeartbeat.body.parse(body);
      const result = await metrics.heartbeat({ userId, enrollmentId: owned.value.enrollmentId, deviceKey: attemptId,
        tickKey: input.clientEventId, visible: input.visible && input.interactionAgeMs < 60000 });
      return result.status === "success" ? { status: "success", value: { accepted: true, rowVersion: owned.value.rowVersion } } : result;
    }
    if (name === "feedbackViewed") {
      const result = await metrics.feedbackViewed({ userId, attemptId, activityKey: String(body.activityKey) });
      return result.status === "success" ? { status: "success", value: { accepted: true, rowVersion: owned.value.rowVersion } } : result;
    }
    return { status: "conflict" };
  } };
}
