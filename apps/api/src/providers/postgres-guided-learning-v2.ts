import { randomUUID } from "node:crypto";
import { matchesGuideRevisionV2, readEditorSourceSectionsV2 } from "../guided-learning/v2/source-sections.js";
import { learningEventTime } from "../guided-learning/time-zone.js";
import type { S3ObjectStorage } from "./s3-object-storage.js";
import { academicResources, referenceKey } from "../guided-learning/v2/concepts.js";
import type { V2HttpContracts } from "@cediah/contracts";
import { sql, type Insertable, type Selectable, type Transaction } from "kysely";
import {
  RoutePackageSchema,
  validateRoutePackage,
  V2BoundRouteDefinitionSchema,
  V2EditorSourceCatalogSchema,
  V2EditorWorkspaceResponseSchema,
  type V2EditorPathSummary,
  V2BindingsSchema,
  V2PolicySnapshotSchema,
  V2AnswerSchema,
  V2ImageResourceSchema,
  toV2PublicActivity,
  V2HeartbeatSchema,
  type RoutePackage,
  type RouteActivity,
  type RouteValidationIssue,
  type V2AttemptManifest,
  type V2FeedbackSource,
  type V2BoundRouteDefinition,
} from "@cediah/contracts";
import type {
  CediahDatabase,
  DatabaseClient,
  JsonValue,
  LearningPathTable,
  LearningPathVersionTable,
  LearningV2BindingTable,
} from "../db/database.js";
import {
  guidedV2PolicySnapshot,
  prepareGuidedV2Draft,
  type GuidedV2Bindings,
  type PreparedGuidedV2Draft,
  guidedV2ItemRevisionHash,
  initialGuidedV2AttemptResume,
  parseGuidedV2AttemptResume,
  parseGuidedV2AttemptSnapshot,
  prepareGuidedV2AttemptSnapshot,
  accessibleVariant,
  activeGuidedV2ActivityKey,
  type GuidedV2AttemptResume,
  type GuidedV2AttemptSnapshot,
  type GuidedV2AttemptTarget,
} from "../guided-learning/v2/service.js";
import { guidedV2AttemptManifest } from "../guided-learning/v2/manifests.js";
import { convertGuidedV1, readUpgradeEvidence, upgradeEvidenceVersions, acceptsUpgradeFact } from "../guided-learning/v2/upgrade.js";
import { awardObjectiveV2, awardPracticeV2, lockLearningRewards } from "../guided-learning/rewards.js";
import { calculateMetricsV2, heartbeatIntervalV2, type MetricLearnerV2, type MetricAssessmentV2, type MetricHeartbeatV2 } from "../guided-learning/v2/metrics.js";
import { rebuildGuidedV2Evidence, type GuidedV2EvidenceEvent, type GuidedV2EvidenceState } from "../guided-learning/v2/evidence.js";
import { scheduleReviewV2, type ReviewResponseV2, type ReviewStateV2 } from "../guided-learning/v2/scheduler.js";
import { gradeBasicActivity, type BasicGradingResult } from "../guided-learning/v2/grading.js";
import { hashRoutePackage } from "../guided-learning/v2/validation.js";
import { validateBoundRoutePackage } from "../guided-learning/v2/validation.js";
import { canTransitionLearningPath } from "../guided-learning/service.js";
import { hashLearningSnapshot } from "../guided-learning/snapshot-hash.js";
import {
  ROUTE_IMPORT_TTL_MS, diffRoutePackages, hashImportBindings, importIssue, parseRouteImport,
  type RouteImportDiff,
} from "../guided-learning/v2/import.js";

type Tx = Transaction<CediahDatabase>;
type Path = Selectable<LearningPathTable>;
type Version = Selectable<LearningPathVersionTable>;
type LoadedDefinition = { pathVersionId: string; definition: RoutePackage };
type MutationEvidence = (transaction: Tx, enrollmentId: string, definition: LoadedDefinition, at: Date) => Promise<GuidedV2EvidenceState>;
type GuidedV2AssetStorage = Pick<S3ObjectStorage, "bucket" | "createDownloadUrl"> & Partial<Pick<S3ObjectStorage, "hashObject">>;
export type GuidedV2DefinitionMetadata = Pick<Version, "id" | "policy_version" | "status" | "edit_version"> & { updatedAt: string };
export type GuidedV2DefinitionReader = (transaction: Tx, id: string, metadata?: GuidedV2DefinitionMetadata | null) => Promise<RoutePackage | null>;
const definitionReaders = new WeakMap<DatabaseClient, GuidedV2DefinitionReader>();
const immutableDefinitions = new WeakSet<RoutePackage>();
const activitySnapshots = new WeakMap<RoutePackage, Map<string, NonNullable<ReturnType<typeof prepareGuidedV2AttemptSnapshot>>>>();
function freezeGuidedV2Value(value: unknown): void {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeGuidedV2Value(child);
  Object.freeze(value);
}

export type GuidedV2SnapshotReader = (attemptId: string, raw: unknown) => GuidedV2AttemptSnapshot | null;
/** Request-local only. Every use compares the complete freshly read JSON, so a
 * changed/corrupt snapshot is validated again even within the same request. */
export function createGuidedV2SnapshotReader(): GuidedV2SnapshotReader {
  const entries = new Map<string, { encoded: string; parsed: GuidedV2AttemptSnapshot | null; bytes: number }>();
  let bytes = 0;
  const remove = (id: string) => { bytes -= entries.get(id)?.bytes ?? 0; entries.delete(id); };
  return (attemptId, raw) => {
    const encoded = JSON.stringify(raw);
    if (typeof encoded !== "string") return parseGuidedV2AttemptSnapshot(raw);
    const cached = entries.get(attemptId);
    if (cached?.encoded === encoded) return cached.parsed;
    remove(attemptId);
    const parsed = parseGuidedV2AttemptSnapshot(raw);
    const weight = Buffer.byteLength(encoded, "utf8");
    if (weight <= 2 * 1024 * 1024) {
      freezeGuidedV2Value(parsed);
      while (entries.size >= 128 || bytes + weight > 2 * 1024 * 1024) remove(entries.keys().next().value!);
      entries.set(attemptId, { encoded, parsed, bytes: weight }); bytes += weight;
    }
    return parsed;
  };
}

/** Content-only preparation shared across learners; authorization and target
 * eligibility remain fresh in the caller. Never share adaptive assessments. */
export function prepareCachedGuidedV2ActivitySnapshot(definition: RoutePackage, pathVersionId: string,
  target: Parameters<typeof prepareGuidedV2AttemptSnapshot>[2]) {
  if (target.kind === "assessment" || !immutableDefinitions.has(definition)) return prepareGuidedV2AttemptSnapshot(definition, pathVersionId, target);
  const snapshots = activitySnapshots.get(definition) ?? new Map<string, NonNullable<ReturnType<typeof prepareGuidedV2AttemptSnapshot>>>();
  activitySnapshots.set(definition, snapshots);
  const key = JSON.stringify([pathVersionId, target.kind, target.key]);
  let snapshot = snapshots.get(key);
  if (!snapshot) {
    const prepared = prepareGuidedV2AttemptSnapshot(definition, pathVersionId, target);
    if (!prepared) return null;
    snapshot = { ...prepared, target: { ...prepared.target } };
    if (snapshots.size >= 64) snapshots.delete(snapshots.keys().next().value!);
    snapshots.set(key, snapshot);
  }
  return { ...snapshot, target: { ...snapshot.target }, activities: [...snapshot.activities], orderedKeys: [...snapshot.orderedKeys] };
}

/** Cache only immutable published content, scoped to one database client. Never
 * cache authorization or learner facts. Metadata is read on every invocation. */
export function createGuidedV2DefinitionReader(database: DatabaseClient,
  options: { monotonicNow?: () => number } = {}): GuidedV2DefinitionReader {
  const existing = options.monotonicNow ? undefined : definitionReaders.get(database);
  if (existing) return existing;
  const clock = options.monotonicNow ?? (() => performance.now());
  const entries = new Map<string, { fingerprint: string; definition: RoutePackage; bytes: number; expires: number }>();
  type Loaded = { fingerprint: string; definition: RoutePackage; reusable: boolean };
  const loading = new Map<string, { fingerprint: string; promise: Promise<Loaded | null> }>();
  let bytes = 0;
  const remove = (id: string) => { const entry = entries.get(id); if (entry) bytes -= entry.bytes; entries.delete(id); };
  const reader: GuidedV2DefinitionReader = async (transaction, id, knownMetadata) => {
    const now = clock();
    for (const [key, entry] of entries) if (entry.expires <= now) remove(key);
    const query = transaction.selectFrom("learning_path_versions")
      .select(["id", "policy_version", "status", "edit_version"])
      .select(sql<string>`updated_at::text`.as("updatedAt")).where("id", "=", id);
    const metadata = knownMetadata === undefined ? await query.executeTakeFirst() : knownMetadata;
    if (!metadata || metadata.id !== id || metadata.policy_version !== "guided-v2.0") { remove(id); return null; }
    const fingerprint = JSON.stringify(metadata);
    const cached = entries.get(id);
    if (cached?.fingerprint === fingerprint && metadata.status === "published" && metadata.policy_version === "guided-v2.0") {
      entries.delete(id); entries.set(id, cached);
      return cached.definition;
    }
    const pending = loading.get(id);
    if (metadata.status === "published" && pending?.fingerprint === fingerprint) {
      // Every waiter has checked metadata in its own transaction. Share only a
      // matching immutable published body; a failed producer never poisons it.
      const shared = await pending.promise.catch(() => null);
      if (shared?.reusable && shared.fingerprint === fingerprint) return shared.definition;
    }
    remove(id);
    const load = async (): Promise<Loaded | null> => {
      const row = await query.select("definition_v2_json").executeTakeFirst();
      const parsed = RoutePackageSchema.safeParse(row?.definition_v2_json);
      if (!row || row.policy_version !== "guided-v2.0" || !parsed.success) return null;
      const { definition_v2_json: raw, ...current } = row;
      const weight = Buffer.byteLength(JSON.stringify(raw), "utf8");
      const reusable = current.status === "published" && weight <= 8 * 1024 * 1024;
      if (reusable) {
        freezeGuidedV2Value(parsed.data); immutableDefinitions.add(parsed.data);
        remove(id);
        while (entries.size >= 8 || bytes + weight > 8 * 1024 * 1024) remove(entries.keys().next().value!);
        entries.set(id, { fingerprint: JSON.stringify(current), definition: parsed.data, bytes: weight, expires: clock() + 60000 });
        bytes += weight;
      }
      return { fingerprint: JSON.stringify(current), definition: parsed.data, reusable };
    };
    const promise = load();
    const entry = { fingerprint, promise };
    const tracked = metadata.status === "published" && (loading.size < 8 || loading.has(id));
    if (tracked) loading.set(id, entry);
    try { return (await promise)?.definition ?? null; }
    finally { if (tracked && loading.get(id) === entry) loading.delete(id); }
  };
  if (!options.monotonicNow) definitionReaders.set(database, reader);
  return reader;
}
type Binding = Selectable<LearningV2BindingTable>;

function v2Audit(transaction: Tx) {
  return transaction.withTables<{ guided_v2_audit: CediahDatabase["audit_log"] }>().withSchema("private");
}

/** Narrow definer function preserves the original actor row lock without identity writes. */
export async function v2LockActor(transaction: Tx, userId: string) {
  const result = await sql<{ id: string | null }>`select private.lock_guided_v2_actor(${userId}::uuid) as id`.execute(transaction);
  const id = result.rows[0]?.id;
  return id ? { id } : undefined;
}

async function v2LockCatalog(transaction: Tx, kind: "topic" | "source" | "asset", id: string) {
  await sql`select private.lock_guided_v2_catalog(${kind}::text, ${id}::uuid)`.execute(transaction);
}


async function v2MetricEvent(transaction: Tx, input: {
  userId: string; enrollmentId: string; pathVersionId: string; kind: string; semanticKey: string; at: Date;
  interval?: { start: string; end: string };
  objective?: { objectiveKey: string; dueAt: string };
}) {
  await transaction.insertInto("learning_events").values({ user_id: input.userId,
    enrollment_id: input.enrollmentId, attempt_id: null, event_type: input.kind, semantic_key: input.semanticKey,
    payload_json: { pathVersionId: input.pathVersionId, ...(input.interval ?? {}), ...(input.objective ?? {}) },
    policy_version: "guided-v2.0", ...await learningEventTime(transaction, input.userId, input.at),
  }).onConflict((conflict) => conflict.columns(["user_id", "semantic_key"]).doNothing()).execute();
}

export type GuidedV2StorageResult<T> =
  | { status: "success"; value: T }
  | { status: "invalid"; issues: RouteValidationIssue[] }
  | { status: "forbidden" | "not_found" | "conflict" | "version_conflict" | "rate_limited" };

export type GuidedV2ImportResult =
  | { status: "success"; value: {
    importId: string; hash: string; expiresAt: string; issues: RouteValidationIssue[];
    diff: RouteImportDiff[]; readyToImport: boolean;
  } }
  | { status: "invalid"; issues: RouteValidationIssue[] }
  | { status: "forbidden" | "not_found" | "conflict" | "version_conflict" | "too_large" | "rate_limited" };

export type GuidedV2DraftReceipt = { pathId: string; pathVersionId: string; editVersion: number; status: "draft" };

async function storedImportReceipt(transaction: Tx, importId: string, pathId: string | null, versionId: string | null): Promise<GuidedV2DraftReceipt | null> {
  if (!pathId || !versionId) return null;
  const row = await v2Audit(transaction).selectFrom("guided_v2_audit").select("metadata")
    .where("action", "=", "learning_path_v2_imported")
    .where("target_id", "=", pathId)
    .where(sql<boolean>`metadata->>'importId' = ${importId}`)
    .orderBy("occurred_at", "desc").executeTakeFirst();
  const metadata = row?.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)
    || metadata.versionId !== versionId || typeof metadata.editVersion !== "number") return null;
  return { pathId, pathVersionId: versionId, editVersion: metadata.editVersion, status: "draft" };
}

type EditorIdentity = { actorUserId: string; canEdit: boolean; canEditAll: boolean };

function sqlConflict(error: unknown): boolean {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  return code === "23503" || code === "23505" || code === "23514" || code === "P0001";
}

async function latestVersion(transaction: Tx, pathId: string): Promise<Version | undefined> {
  return transaction.selectFrom("learning_path_versions").selectAll()
    .where("path_id", "=", pathId).orderBy("version_number", "desc")
    .forUpdate().executeTakeFirst();
}

function bindingRow(pathVersionId: string, key: string, kind: Binding["kind"]): Insertable<LearningV2BindingTable> {
  return {
    path_version_id: pathVersionId,
    local_key: key,
    kind,
    topic_content_id: null,
    source_content_id: null,
    resource_revision_id: null,
    asset_id: null,
    document_sha256: null,
    asset_sha256: null,
    rights_status: null,
    rights_credit: null,
  };
}

async function insertBindings(transaction: Tx, pathVersionId: string, prepared: PreparedGuidedV2Draft): Promise<void> {
  const rows: Insertable<LearningV2BindingTable>[] = [{
    ...bindingRow(pathVersionId, "topic", "topic"),
    topic_content_id: prepared.bindings.topicContentId,
  }];
  const sources = new Map(prepared.definition.sources.map((source) => [source.key, source]));
  for (const source of prepared.bindings.sources) {
    rows.push({
      ...bindingRow(pathVersionId, source.key, "source"),
      source_content_id: source.sourceContentId,
      resource_revision_id: source.resourceRevisionId,
      document_sha256: sources.get(source.key)!.documentSha256,
    });
  }
  const assets = new Map(prepared.definition.assets.map((asset) => [asset.key, asset]));
  for (const asset of prepared.bindings.assets) {
    const definition = assets.get(asset.key)!;
    rows.push({
      ...bindingRow(pathVersionId, asset.key, "asset"),
      asset_id: asset.assetId,
      asset_sha256: definition.sha256,
      rights_status: definition.rightsStatus,
      rights_credit: definition.credit,
    });
  }
  await transaction.insertInto("learning_v2_bindings").values(rows).execute();
}

async function validateImportCatalog(
  transaction: Tx, definition: RoutePackage, bindings: GuidedV2Bindings,
  actorUserId: string, canEditAll: boolean,
  assetStorage?: GuidedV2AssetStorage,
  requirePublished = false,
): Promise<RouteValidationIssue[]> {
  const blockers: RouteValidationIssue[] = [];
  const references = definition.concepts?.flatMap(item => item.resources) ?? [];
  const resolved = new Set((await academicResources(transaction, references)).map(referenceKey));
  for (const [index, concept] of (definition.concepts ?? []).entries()) {
    if (concept.resources.some(item => !resolved.has(referenceKey(item)))) blockers.push(
      importIssue("SOURCE_UNRESOLVED", "/concepts/" + index, "El recurso no está disponible.", "Vuelve a vincular el material publicado o su sección."));
  }
  await v2LockCatalog(transaction, "topic", bindings.topicContentId);
  const topic = await transaction.selectFrom("content_items").selectAll()
    .where("id", "=", bindings.topicContentId).executeTakeFirst();
  if (!topic || topic.kind !== "topic" || (topic.status !== "published" && topic.author_user_id !== actorUserId && !canEditAll)) blockers.push(
    importIssue("SOURCE_UNRESOLVED", "/bindings/topicContentId", "El tema no está disponible para este editor.", "Selecciona un tema autorizado del catálogo."),
  );
  else if (requirePublished && (topic.status !== "published" || topic.catalog_visibility !== "catalog")) blockers.push(
    importIssue("SOURCE_UNRESOLVED", "/bindings/topicContentId", "El tema no está disponible para estudiantes.",
      "Publica el tema en el catálogo antes de publicar la ruta."),
  );
  const sourceBindings = new Map(bindings.sources.map((item) => [item.key, item]));
  const checkedSources = new Set<string>();
  for (const [index, source] of definition.sources.entries()) {
    const binding = sourceBindings.get(source.key);
    if (!binding && source.kind === "reference" && source.url && source.verification === "verified") continue;
    if (!binding?.sourceContentId || !binding.resourceRevisionId) {
      blockers.push(importIssue("SOURCE_UNRESOLVED", `/sources/${index}`, `Falta vincular la fuente ${source.key} a una revisión de guía.`, "Selecciona una guía y revisión explícitas."));
      continue;
    }
    // A single pinned guide can supply many excerpts. Check each distinct
    // binding and declared digest once, without skipping any per-excerpt checks.
    const identity = [binding.sourceContentId, binding.resourceRevisionId, source.documentSha256].join(":");
    if (checkedSources.has(identity)) continue;
    checkedSources.add(identity);
    await v2LockCatalog(transaction, "source", binding.resourceRevisionId);
    const revision = await transaction.selectFrom("learning_resource_revisions")
      .innerJoin("learning_resources", "learning_resources.id", "learning_resource_revisions.resource_id")
      .innerJoin("content_items", "content_items.id", "learning_resources.source_content_id")
      .select([
        "learning_resource_revisions.payload_hash", "learning_resource_revisions.payload_json",
        "learning_resource_revisions.source_version", "learning_resources.projection",
        "learning_resources.retired_at", "learning_resources.source_content_id",
        "content_items.kind", "content_items.status", "content_items.author_user_id",
        "content_items.version", "content_items.catalog_visibility", "content_items.title",
        sql<JsonValue>`case when learning_resource_revisions.source_version <> content_items.version
          then content_items.content end`.as("current_content"),
      ]).where("learning_resource_revisions.id", "=", binding.resourceRevisionId).executeTakeFirst();
    if (!revision || revision.source_content_id !== binding.sourceContentId || revision.projection !== "guide"
      || revision.retired_at || revision.kind !== "guide"
      || (revision.status !== "published" && revision.author_user_id !== actorUserId && !canEditAll)
      || (revision.catalog_visibility !== "catalog" && revision.author_user_id !== actorUserId && !canEditAll)) {
      blockers.push(importIssue("SOURCE_UNRESOLVED", `/sources/${index}`, `La guía ${source.key} no coincide con el binding o no es accesible.`, "Elige la guía y revisión autorizadas por ID."));
      continue;
    }
    if (requirePublished && (revision.status !== "published" || revision.catalog_visibility !== "catalog")) {
      const archived = revision.status === "archived";
      blockers.push(importIssue("SOURCE_UNRESOLVED", `/sources/${index}/binding`,
        archived ? `La guía «${revision.title}» está archivada.` : `La guía «${revision.title}» no está disponible para estudiantes.`,
        archived ? "Desarchiva la guía en Publicar contenido y vuelve a comprobar la ruta."
          : "Publica la guía en el catálogo y vuelve a comprobar la ruta."));
      continue;
    }
    if (revision.payload_hash.toLowerCase() !== source.documentSha256.toLowerCase()
      || !matchesGuideRevisionV2(revision, { id: binding.sourceContentId, version: revision.version,
        title: revision.title, content: revision.current_content })) blockers.push(
      importIssue("SOURCE_CHANGED", `/sources/${index}/documentSha256`, `La guía «${revision.title}» no coincide con la versión vinculada.`,
        "Comprueba los fragmentos y vincula la versión actual de la guía antes de solicitar otra revisión."),
    );
  }
  for (const [index, asset] of definition.assets.entries()) {
    const binding = bindings.assets.find((item) => item.key === asset.key);
    if (!binding) {
      blockers.push(importIssue("ASSET_REQUIRED", `/assets/${index}`, `Falta el binding del asset ${asset.key}.`, "Selecciona un asset del catálogo."));
      continue;
    }
    await v2LockCatalog(transaction, "asset", binding.assetId);
    const row = await transaction.selectFrom("content_assets")
      .innerJoin("content_items", "content_items.id", "content_assets.content_item_id")
      .select(["content_assets.status as asset_status", "content_assets.owner_user_id", "content_assets.kind", "content_assets.original_file_name",
        "content_assets.storage_bucket", "content_assets.storage_path", "content_assets.size_bytes", "content_assets.mime_type",
        "content_items.author_user_id", "content_items.status as content_status", "content_items.catalog_visibility"])
      .where("content_assets.id", "=", binding.assetId).executeTakeFirst();
    if (!row || row.asset_status !== "ready" || row.kind !== asset.mediaType || row.original_file_name !== asset.originalFileName
      || (row.owner_user_id !== actorUserId && row.content_status !== "published" && !canEditAll)
      || (row.catalog_visibility !== "catalog" && row.owner_user_id !== actorUserId && !canEditAll)) {
      blockers.push(importIssue("ASSET_REQUIRED", `/assets/${index}`, `El asset ${asset.key} no está disponible para este editor.`, "Selecciona un asset accesible y listo."));
      continue;
    }
    if (requirePublished && (row.content_status !== "published" || row.catalog_visibility !== "catalog")) {
      blockers.push(importIssue("ASSET_REQUIRED", `/assets/${index}/binding`,
        "El archivo no está disponible para estudiantes.", "Publica en el catálogo el material que contiene este archivo."));
      continue;
    }
    const ownFile = row.owner_user_id === actorUserId;
    const declaredReuse = ["licensed", "public_domain"].includes(asset.rightsStatus);
    // A declaration is pinned to the editorial package; publication still requires its human review.
    if (!((asset.rightsStatus === "owned" && ownFile)
      || (declaredReuse && (ownFile || canEditAll) && asset.credit.trim()))) {
      blockers.push(importIssue("ASSET_RIGHTS", `/assets/${index}/rightsStatus`,
        `Los derechos del asset ${asset.key} no están acreditados por su propietario o un administrador.`,
        "El propietario o un administrador debe declarar la licencia o dominio público y aportar el crédito y procedencia antes de la revisión editorial."));
      continue;
    }
    if (declaredReuse && !asset.sha256) {
      blockers.push(importIssue("VALIDATION_PENDING", `/assets/${index}/sha256`,
        `La reutilización del asset ${asset.key} requiere identificar el archivo exacto.`, "Incluye su SHA-256 para comprobar el archivo del almacenamiento."));
      continue;
    }
    if (asset.sha256) {
      if (!assetStorage?.hashObject || row.storage_bucket !== assetStorage.bucket) {
        blockers.push(importIssue("VALIDATION_PENDING", `/assets/${index}/sha256`,
          `No se puede comprobar el archivo almacenado de ${asset.key}.`, "Configura el almacenamiento autorizado y repite la comprobación."));
        continue;
      }
      try {
        const actual = await assetStorage.hashObject({ key: row.storage_path, maxBytes: Number(row.size_bytes) });
        if (!actual) blockers.push(importIssue("ASSET_REQUIRED", `/assets/${index}`,
          `El archivo de ${asset.key} no existe en el almacenamiento.`, "Vuelve a vincular un archivo disponible."));
        else if (actual.sha256.toLowerCase() !== asset.sha256.toLowerCase() || actual.sizeBytes !== Number(row.size_bytes)
          || actual.contentType !== row.mime_type) blockers.push(importIssue("SOURCE_CHANGED", `/assets/${index}/sha256`,
          `Los bytes o metadatos del archivo ${asset.key} no coinciden con la revisión.`, "Comprueba el archivo correcto y solicita revisión del paquete actualizado."));
      } catch {
        blockers.push(importIssue("VALIDATION_PENDING", `/assets/${index}/sha256`,
          `No se pudo terminar la comprobación del archivo ${asset.key}.`, "Comprueba su disponibilidad y tamaño y vuelve a validar; no se aceptó el hash declarado."));
      }
    }
  }
  return blockers;
}

async function boundDefinition(transaction: Tx, path: Path, version: Version): Promise<V2BoundRouteDefinition> {
  const definition = RoutePackageSchema.parse(version.definition_v2_json);
  const rows = await transaction.selectFrom("learning_v2_bindings").selectAll()
    .where("path_version_id", "=", version.id).execute();
  const byKindAndKey = new Map(rows.map((row) => [`${row.kind}:${row.local_key}`, row]));
  const topic = byKindAndKey.get("topic:topic");
  if (!topic?.topic_content_id || topic.topic_content_id !== path.topic_content_id) {
    throw new Error("Missing or inconsistent v2 topic binding");
  }
  const bindings: GuidedV2Bindings = {
    topicContentId: topic.topic_content_id,
    sources: definition.sources.flatMap((source) => {
      const row = byKindAndKey.get(`source:${source.key}`);
      return row ? [{
        key: source.key,
        sourceContentId: row.source_content_id,
        resourceRevisionId: row.resource_revision_id,
      }] : [];
    }),
    assets: definition.assets.flatMap((asset) => {
      const row = byKindAndKey.get(`asset:${asset.key}`);
      return row?.asset_id ? [{ key: asset.key, assetId: row.asset_id }] : [];
    }),
  };
  const contentHash = hashRoutePackage(definition);
  const approval = version.status === "approved" || version.status === "published"
    ? await v2Audit(transaction).selectFrom("guided_v2_audit").select(["actor_user_id", "metadata"])
      .where("action", "=", "learning_path_v2_approved")
      .where("target_id", "=", path.id)
      .where(sql<boolean>`metadata->>'versionId' = ${version.id}`)
      .orderBy("occurred_at", "desc").executeTakeFirst()
    : undefined;
  const approvedHash = approval?.metadata && typeof approval.metadata === "object" && !Array.isArray(approval.metadata)
    && approval.metadata.contentHash === contentHash ? contentHash : null;
  return V2BoundRouteDefinitionSchema.parse({
    ...(path.archived_at ? { archivedAt: path.archived_at.toISOString() } : {}),
    ...(path.trashed_at ? { trashedAt: path.trashed_at.toISOString() } : {}),
    engineVersion: "guided-v2",
    pathId: path.id,
    pathVersionId: version.id,
    editVersion: version.edit_version,
    status: version.status,
    contentHash,
    bindings,
    definition,
    policyVersion: version.policy_version,
    schedulerVersion: "scheduler-v2.0",
    policySnapshot: V2PolicySnapshotSchema.parse(version.policy_json),
    reviewedContentHash: approvedHash,
    approvedBy: approvedHash ? approval?.actor_user_id : null,
  });
}

async function publicationIssues(transaction: Tx, route: V2BoundRouteDefinition, actorUserId: string, canEditAll: boolean, canPublish: boolean, assetStorage?: GuidedV2AssetStorage) {
  const catalog = await validateImportCatalog(transaction, route.definition, route.bindings, actorUserId, canEditAll, assetStorage, true);
  const bound = validateBoundRoutePackage(route.definition, route.bindings, {
    actorCanPublish: canPublish,
    topicAvailable: !catalog.some((issue) => issue.path === "/bindings/topicContentId"),
    contentHash: route.contentHash,
    reviewedContentHash: route.reviewedContentHash,
    reviewActorId: route.approvedBy,
    sources: route.definition.sources.flatMap((source) => {
      const binding = route.bindings.sources.find((item) => item.key === source.key);
      return binding?.sourceContentId && binding.resourceRevisionId ? [{
        key: source.key, sourceContentId: binding.sourceContentId, resourceRevisionId: binding.resourceRevisionId,
        documentSha256: source.documentSha256, available: true,
      }] : [];
    }),
    assets: route.definition.assets.flatMap((asset) => {
      const binding = route.bindings.assets.find((item) => item.key === asset.key);
      return binding ? [{ key: asset.key, assetId: binding.assetId, sha256: asset.sha256,
        rightsStatus: asset.rightsStatus, available: true }] : [];
    }),
  });
  if (!catalog.length && !await v2ContentAvailable(transaction, route.pathVersionId, {
    pathVersionId: route.pathVersionId, definition: route.definition,
  })) {
    catalog.push(importIssue("SOURCE_UNRESOLVED", "/bindings",
      "La ruta tiene recursos que los estudiantes no pueden abrir.",
      "Publica el tema y los materiales vinculados en el catálogo o cambia los vínculos."));
  }
  return [...catalog, ...bound.issues.filter(issue => !catalog.some(item => item.code === issue.code && item.path === issue.path))];
}


async function insertEditorDraft(transaction: Tx, prepared: PreparedGuidedV2Draft, actorUserId: string): Promise<GuidedV2StorageResult<V2BoundRouteDefinition>> {
  const topic = await transaction.selectFrom("content_items").select("id").where("id", "=", prepared.bindings.topicContentId).where("kind", "=", "topic").executeTakeFirst();
  if (!topic) return { status: "not_found" };
  const route = prepared.definition.route;
  const path = await transaction.insertInto("learning_paths").values({
    topic_content_id: topic.id,
    slug: route.slug,
    title: route.title,
    summary: route.summary,
    cover_asset_id: null,
    cover_key: route.coverKey,
    created_by: actorUserId,
  }).returningAll().executeTakeFirstOrThrow();
  const version = await transaction.insertInto("learning_path_versions").values({
    path_id: path.id,
    version_number: 1,
    policy_version: "guided-v2.0",
    policy_json: guidedV2PolicySnapshot as JsonValue,
    definition_v2_json: JSON.parse(prepared.canonicalJson) as JsonValue,
    release_notes: "",
  }).returningAll().executeTakeFirstOrThrow();
  await insertBindings(transaction, version.id, prepared);
  await v2Audit(transaction).insertInto("guided_v2_audit").values({
    action: "learning_path_v2_created",
    actor_user_id: actorUserId,
    target_type: "learning_path",
    target_id: path.id,
    metadata: { versionId: version.id, contentHash: prepared.contentHash },
  }).execute();
  return { status: "success" as const, value: await boundDefinition(transaction, path, version) };
}

async function editorReceipt<T>(transaction: Tx, actorUserId: string, key: string | undefined, request: unknown, mutate: () => Promise<GuidedV2StorageResult<T>>): Promise<GuidedV2StorageResult<T>> {
  if (!key) return mutate();
  const hash = hashLearningSnapshot(request);
  const previous = await transaction.selectFrom("learning_mutation_receipts").select(["request_hash", "response_json"]).where("user_id", "=", actorUserId).where("idempotency_key", "=", key).executeTakeFirst();
  if (previous) {
    if (previous.request_hash !== hash || !previous.response_json) return { status: "conflict" };
    return previous.response_json as GuidedV2StorageResult<T>;
  }
  const result = await mutate();
  await transaction.insertInto("learning_mutation_receipts").values({ user_id: actorUserId, idempotency_key: key, request_hash: hash, response_json: result as JsonValue, http_status: result.status === "success" ? 200 : 409 }).execute();
  return result;
}

export function createPostgresGuidedLearningV2Provider(database: DatabaseClient, options: { now?: () => Date; assetStorage?: GuidedV2AssetStorage } = {}) {
  return {
    async organizePath(input: { actorUserId: string; canEditAll: boolean; canPublish: boolean; pathId: string } &
        ReturnType<typeof V2HttpContracts.editorOrganize.body.parse>) {
      return database.transaction().execute(async transaction => {
        const path = await transaction.selectFrom("learning_paths").selectAll().where("id", "=", input.pathId).forUpdate().executeTakeFirst();
        if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" as const };
        if (path.published_version_id && !input.canPublish) return { status: "forbidden" as const };
        const version = await latestVersion(transaction, path.id);
        const archivedAt = path.archived_at?.toISOString() ?? null;
        const trashedAt = path.trashed_at?.toISOString() ?? null;
        if (!version || version.id !== input.versionId || version.edit_version !== input.expectedVersion ||
            input.archivedAt !== archivedAt || input.trashedAt !== trashedAt ||
            Boolean(trashedAt) !== (input.action === "recover") ||
            (input.action === "archive" && archivedAt) || (input.action === "restore" && !archivedAt)) return { status: "conflict" as const };
        const now = options.now?.() ?? new Date();
        const updated = await transaction.updateTable("learning_paths").set({
          archived_at: input.action === "restore" ? null : path.archived_at ?? now,
          trashed_at: input.action === "trash" ? now : null, updated_at: now,
        }).where("id", "=", path.id).returning(["archived_at", "trashed_at"]).executeTakeFirstOrThrow();
        await transaction.insertInto("audit_log").values({
          action: "learning_path_" + input.action, actor_user_id: input.actorUserId, target_type: "learning_path",
          target_id: path.id, metadata: { versionId: version.id, previousArchive: archivedAt, previousTrash: trashedAt },
        }).execute();
        return { status: "success" as const, value: { archivedAt: updated.archived_at?.toISOString() ?? null, trashedAt: updated.trashed_at?.toISOString() ?? null } };
      });
    },
    async listEditorPaths(input: { actorUserId: string; canEditAll: boolean }) {
      const result = await sql<V2EditorPathSummary>`
        select p.id as "pathId", v.definition_v2_json->'route'->>'title' as title, t.title as "topicTitle",
          v.id as "versionId", v.edit_version as "editVersion",
          jsonb_array_length(v.definition_v2_json->'objectives') as "objectiveCount",
          jsonb_array_length(v.definition_v2_json->'activities') as "activityCount",
          to_char(greatest(p.updated_at,v.updated_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "updatedAt",
          to_char(p.trashed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "trashedAt",
          jsonb_array_length(v.definition_v2_json->'units') as "unitCount",
          v.status, v.version_number as "versionNumber",
          to_char(p.archived_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "archivedAt"
        from public.learning_paths p
        join lateral (
          select id, edit_version, updated_at, status, version_number, policy_version, definition_v2_json
          from public.learning_path_versions where path_id = p.id
          order by version_number desc limit 1
        ) v on true
        join public.content_items t on t.id = p.topic_content_id
        where v.policy_version = 'guided-v2.0'
          and (${input.canEditAll} or p.created_by = ${input.actorUserId}::uuid)
        order by p.updated_at desc, p.id
      `.execute(database);
      return V2EditorWorkspaceResponseSchema.parse({ items: result.rows });
    },
    getEditorSourceSections(input: { actorUserId: string; canEditAll: boolean; resourceRevisionId: string }) {
      return readEditorSourceSectionsV2(database, input);
    },
    async listEditorSourceCatalog(input: { actorUserId: string; canEditAll: boolean; q?: string; scope?: "resources"; cursor?: string; limit: number }) {
      if (input.scope === "resources") return V2EditorSourceCatalogSchema.parse({
        topics: [], items: [], nextCursor: null, resources: await academicResources(database, input.q?.trim() ?? ""),
      });
      let guides = database.selectFrom("content_items").select(["id", "title", "version"])
        .where("kind", "=", "guide").where("status", "!=", "archived")
        .where((eb) => eb.or([eb("status", "=", "published"), eb("author_user_id", "=", input.actorUserId), ...(input.canEditAll ? [eb.val(true)] : [])]))
        .where((eb) => eb.or([eb("catalog_visibility", "=", "catalog"), eb("author_user_id", "=", input.actorUserId), ...(input.canEditAll ? [eb.val(true)] : [])]));
      if (input.q) guides = guides.where("title", "ilike", `%${input.q.replace(/[\\%_]/g, "\\$&")}%`);
      if (input.cursor) guides = guides.where("id", ">", input.cursor);
      const rows = await guides.orderBy("id").limit(input.limit + 1).execute();
      const visible = rows.slice(0, input.limit);
      const revisions = visible.length ? await database.selectFrom("learning_resource_revisions")
        .innerJoin("learning_resources", "learning_resources.id", "learning_resource_revisions.resource_id")
        .select(["learning_resources.source_content_id", "learning_resource_revisions.id", "learning_resource_revisions.source_version", "learning_resource_revisions.revision_number", "learning_resource_revisions.payload_hash", "learning_resource_revisions.payload_json"])
        .where("learning_resources.source_content_id", "in", visible.map((item) => item.id)).where("learning_resources.projection", "=", "guide").where("learning_resources.retired_at", "is", null)
        .orderBy("learning_resource_revisions.revision_number", "desc").orderBy("learning_resource_revisions.id").execute() : [];
      // Fetch full guide content only for candidates that may have been restored.
      const stale = visible.filter(item => {
        const latest = revisions.find(entry => entry.source_content_id === item.id);
        return latest && latest.source_version < item.version;
      });
      const restored = stale.length ? await database.selectFrom("content_items")
        .select(["id", "version", "content"]).where("id", "in", stale.map(item => item.id))
        .where("status", "=", "published").where("catalog_visibility", "=", "catalog").execute() : [];
      const topics = await database.selectFrom("content_items").select(["id", "title"]).where("kind", "=", "topic").where("status", "!=", "archived")
        .where((eb) => eb.or([eb("status", "=", "published"), eb("author_user_id", "=", input.actorUserId), ...(input.canEditAll ? [eb.val(true)] : [])]))
        .where((eb) => eb.or([eb("catalog_visibility", "=", "catalog"), eb("author_user_id", "=", input.actorUserId), ...(input.canEditAll ? [eb.val(true)] : [])]))
        .orderBy("title").orderBy("id").limit(500).execute();
      return V2EditorSourceCatalogSchema.parse({ topics, items: visible.map((item) => {
        const current = restored.find(row => row.id === item.id && row.version === item.version);
        const revision = revisions.find(entry => entry.source_content_id === item.id
          && (entry.source_version === item.version || current)
          && matchesGuideRevisionV2(entry, { ...item, content: current?.content }));
        return { sourceContentId: item.id, title: item.title, sourceVersion: item.version, revision: revision ? { resourceRevisionId: revision.id, revisionNumber: revision.revision_number, documentSha256: revision.payload_hash } : null };
      }), nextCursor: rows.length > input.limit ? visible[visible.length - 1]!.id : null });
    },
    async validateImport(input: {
      actorUserId: string; canCreate: boolean; canEditAll: boolean; idempotencyKey: string;
      package: unknown; bindings: unknown; targetPathId: string | null; expectedVersion: number | null;
    }): Promise<GuidedV2ImportResult> {
      if (!input.canCreate) return { status: "forbidden" };
      const parsed = parseRouteImport(input.package);
      if (parsed.status !== "success") return parsed;
      const bindings = V2BindingsSchema.safeParse(input.bindings);
      const prepared = prepareGuidedV2Draft(parsed.definition, input.bindings);
      if (!bindings.success || prepared.status !== "success") return {
        status: "invalid", issues: prepared.status === "invalid" ? prepared.issues : [
          importIssue("SCHEMA_INVALID", "/bindings", "Bindings inválidos.", "Corrige las claves e identificadores de catálogo."),
        ],
      };
      if ((input.targetPathId === null) !== (input.expectedVersion === null)) return {
        status: "invalid", issues: [importIssue("SCHEMA_INVALID", "/expectedVersion", "Destino y versión esperada deben enviarse juntos.", "Usa ambos campos para actualizar o ambos null para crear.")],
      };
      const now = options.now?.() ?? new Date();
      const hash = prepared.value.contentHash;
      const bindingsHash = hashImportBindings(bindings.data);
      try {
        return await database.transaction().execute(async (transaction) => {
          const actor = await v2LockActor(transaction, input.actorUserId);
          if (!actor) return { status: "forbidden" as const };
          const existing = await transaction.selectFrom("learning_v2_imports").selectAll()
            .where("actor_user_id", "=", input.actorUserId)
            .where("idempotency_key", "=", input.idempotencyKey).executeTakeFirst();
          if (existing && (existing.content_hash !== hash || existing.bindings_hash !== bindingsHash
            || existing.target_path_id !== input.targetPathId || existing.expected_version !== input.expectedVersion
            || existing.expires_at <= now)) return { status: "conflict" as const };
          const recent = await transaction.selectFrom("learning_v2_imports")
            .select(sql<number>`count(*)::int`.as("count"))
            .where("actor_user_id", "=", input.actorUserId)
            .where("created_at", ">=", new Date(now.getTime() - 10 * 60 * 1000)).executeTakeFirstOrThrow();
          if (!existing && recent.count >= 10) return { status: "rate_limited" as const };

          let before: typeof parsed.definition | null = null;
          let targetVersionId: string | null = null;
          if (input.targetPathId) {
            const path = await transaction.selectFrom("learning_paths").selectAll()
              .where("id", "=", input.targetPathId).executeTakeFirst();
            if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" as const };
            const version = await transaction.selectFrom("learning_path_versions").selectAll()
              .where("path_id", "=", path.id).orderBy("version_number", "desc").executeTakeFirst();
            if (!version || version.policy_version !== "guided-v2.0") return { status: "not_found" as const };
            if (version.status !== "draft" && version.status !== "changes_requested") return { status: "conflict" as const };
            if (version.edit_version !== input.expectedVersion) return { status: "version_conflict" as const };
            before = RoutePackageSchema.parse(version.definition_v2_json);
            targetVersionId = version.id;
          }
          const diff = diffRoutePackages(before, parsed.definition);
          const blockers = await validateImportCatalog(transaction, parsed.definition, bindings.data, input.actorUserId, input.canEditAll, options.assetStorage);
          const issues = [...parsed.issues, ...blockers];
          if (existing) return { status: "success" as const, value: {
            importId: existing.id, hash, expiresAt: existing.expires_at.toISOString(),
            issues, diff, readyToImport: blockers.length === 0,
          } };
          const expiresAt = new Date(now.getTime() + ROUTE_IMPORT_TTL_MS);
          const session = await transaction.insertInto("learning_v2_imports").values({
            actor_user_id: input.actorUserId, idempotency_key: input.idempotencyKey,
            package_key: parsed.definition.packageKey, revision: parsed.definition.revision,
            content_hash: hash, bindings_hash: bindingsHash,
            normalized_json: JSON.parse(prepared.value.canonicalJson) as JsonValue,
            bindings_json: bindings.data as JsonValue, issues_json: JSON.stringify(issues),
            target_path_id: input.targetPathId, target_version_id: targetVersionId,
            expected_version: input.expectedVersion, expires_at: expiresAt,
          }).returning("id").executeTakeFirstOrThrow();
          return { status: "success" as const, value: {
            importId: session.id, hash, expiresAt: expiresAt.toISOString(), issues, diff,
            readyToImport: blockers.length === 0,
          } };
        });
      } catch (error) {
        if (sqlConflict(error)) return { status: "conflict" };
        throw error;
      }
    },
    async commitImport(input: {
      actorUserId: string; canCreate: boolean; canEditAll: boolean; importId: string;
      idempotencyKey: string; hash: string; expectedVersion: number | null;
    }): Promise<GuidedV2StorageResult<GuidedV2DraftReceipt>> {
      if (!input.canCreate) return { status: "forbidden" };
      const now = options.now?.() ?? new Date();
      try {
        return await database.transaction().execute(async (transaction) => {
          const actor = await v2LockActor(transaction, input.actorUserId);
          if (!actor) return { status: "forbidden" as const };
          const session = await transaction.selectFrom("learning_v2_imports").selectAll()
            .where("id", "=", input.importId).forUpdate().executeTakeFirst();
          if (!session || session.actor_user_id !== input.actorUserId) return { status: "not_found" as const };
          const reusedKey = await v2Audit(transaction).selectFrom("guided_v2_audit").select("metadata")
            .where("action", "=", "learning_path_v2_imported")
            .where("actor_user_id", "=", input.actorUserId)
            .where(sql<boolean>`metadata->>'idempotencyKey' = ${input.idempotencyKey}`)
            .executeTakeFirst();
          if (reusedKey && (typeof reusedKey.metadata !== "object" || reusedKey.metadata === null
            || Array.isArray(reusedKey.metadata) || reusedKey.metadata.importId !== session.id)) return { status: "conflict" as const };
          if (session.content_hash !== input.hash || session.expected_version !== input.expectedVersion) return { status: "conflict" as const };
          if (session.state === "committed") {
            const receipt = await storedImportReceipt(transaction, session.id, session.committed_path_id, session.committed_version_id);
            return receipt ? { status: "success" as const, value: receipt } : { status: "conflict" as const };
          }
          if (session.state !== "validated") return { status: "conflict" as const };
          if (session.expires_at <= now) {
            await transaction.updateTable("learning_v2_imports").set({ state: "expired" })
              .where("id", "=", session.id).execute();
            return { status: "conflict" as const };
          }
          const parsed = parseRouteImport(session.normalized_json);
          const bindings = V2BindingsSchema.safeParse(session.bindings_json);
          const prepared = prepareGuidedV2Draft(session.normalized_json, session.bindings_json);
          if (parsed.status !== "success" || !bindings.success || prepared.status !== "success") return { status: "conflict" as const };
          if (prepared.value.contentHash !== session.content_hash || hashImportBindings(bindings.data) !== session.bindings_hash
            || parsed.definition.packageKey !== session.package_key || parsed.definition.revision !== session.revision) return { status: "conflict" as const };
          const blockers = await validateImportCatalog(transaction, parsed.definition, bindings.data, input.actorUserId, input.canEditAll, options.assetStorage);
          if (blockers.length > 0) return { status: "invalid" as const, issues: blockers };

          const priorQuery = transaction.selectFrom("learning_v2_imports").selectAll()
            .where("actor_user_id", "=", input.actorUserId)
            .where("package_key", "=", session.package_key)
            .where("revision", "=", session.revision)
            .where("state", "=", "committed")
            .where("target_path_id", session.target_path_id === null ? "is" : "=", session.target_path_id);
          const prior = await priorQuery.executeTakeFirst();
          if (prior && (prior.content_hash !== session.content_hash || prior.bindings_hash !== session.bindings_hash)) return { status: "conflict" as const };

          let path: Path;
          let version: Version;
          let priorReceipt: GuidedV2DraftReceipt | null = null;
          if (session.target_path_id) {
            const target = await transaction.selectFrom("learning_paths").selectAll()
              .where("id", "=", session.target_path_id).forUpdate().executeTakeFirst();
            if (!target || (!input.canEditAll && target.created_by !== input.actorUserId)) return { status: "not_found" as const };
            const current = await latestVersion(transaction, target.id);
            if (!current || current.id !== session.target_version_id || current.policy_version !== "guided-v2.0") return { status: "version_conflict" as const };
            if (current.status !== "draft" && current.status !== "changes_requested") return { status: "conflict" as const };
            if (current.edit_version !== session.expected_version) return { status: "version_conflict" as const };
            const previous = RoutePackageSchema.parse(current.definition_v2_json);
            if (previous.packageKey !== parsed.definition.packageKey || parsed.definition.revision < previous.revision) return { status: "conflict" as const };
            if (parsed.definition.revision > previous.revision
              && !diffRoutePackages(previous, parsed.definition).some((change) => change.path !== "/revision")) return { status: "conflict" as const };
            const currentHash = hashRoutePackage(previous);
            if (parsed.definition.revision === previous.revision && currentHash !== session.content_hash) return { status: "conflict" as const };
            if (currentHash === session.content_hash) {
              path = target;
              version = current;
            } else {
              const updated = await transaction.updateTable("learning_path_versions").set({
                edit_version: sql<number>`edit_version + 1`, definition_v2_json: JSON.parse(prepared.value.canonicalJson) as JsonValue,
                status: "draft",
              }).where("id", "=", current.id).where("edit_version", "=", session.expected_version!)
                .returningAll().executeTakeFirst();
              if (!updated) return { status: "version_conflict" as const };
              version = updated;
              const route = prepared.value.definition.route;
              path = await transaction.updateTable("learning_paths").set({
                topic_content_id: bindings.data.topicContentId, slug: route.slug, title: route.title,
                summary: route.summary, cover_asset_id: null, cover_key: route.coverKey,
              }).where("id", "=", target.id).returningAll().executeTakeFirstOrThrow();
              await transaction.deleteFrom("learning_v2_bindings").where("path_version_id", "=", version.id).execute();
              await insertBindings(transaction, version.id, prepared.value);
            }
          } else if (prior?.committed_path_id && prior.committed_version_id) {
            priorReceipt = await storedImportReceipt(transaction, prior.id, prior.committed_path_id, prior.committed_version_id);
            if (!priorReceipt) return { status: "conflict" as const };
            const priorPath = await transaction.selectFrom("learning_paths").selectAll()
              .where("id", "=", prior.committed_path_id).executeTakeFirst();
            const priorVersion = await transaction.selectFrom("learning_path_versions").selectAll()
              .where("id", "=", prior.committed_version_id).executeTakeFirst();
            if (!priorPath || !priorVersion) return { status: "conflict" as const };
            path = priorPath;
            version = priorVersion;
          } else {
            const route = prepared.value.definition.route;
            path = await transaction.insertInto("learning_paths").values({
              topic_content_id: bindings.data.topicContentId, slug: route.slug, title: route.title,
              summary: route.summary, cover_asset_id: null, cover_key: route.coverKey,
              created_by: input.actorUserId,
            }).returningAll().executeTakeFirstOrThrow();
            version = await transaction.insertInto("learning_path_versions").values({
              path_id: path.id, version_number: 1, policy_version: "guided-v2.0",
              policy_json: guidedV2PolicySnapshot as JsonValue,
              definition_v2_json: JSON.parse(prepared.value.canonicalJson) as JsonValue,
              release_notes: "",
            }).returningAll().executeTakeFirstOrThrow();
            await insertBindings(transaction, version.id, prepared.value);
          }
          await transaction.updateTable("learning_v2_imports").set({
            state: "committed", committed_path_id: path.id, committed_version_id: version.id,
          }).where("id", "=", session.id).execute();
          await v2Audit(transaction).insertInto("guided_v2_audit").values({
            action: "learning_path_v2_imported", actor_user_id: input.actorUserId,
            target_type: "learning_path", target_id: path.id,
            metadata: { importId: session.id, versionId: version.id, editVersion: priorReceipt?.editVersion ?? version.edit_version,
              contentHash: session.content_hash, idempotencyKey: input.idempotencyKey },
          }).execute();
          return { status: "success" as const, value: priorReceipt ?? {
            pathId: path.id, pathVersionId: version.id, editVersion: version.edit_version, status: "draft" as const,
          } };
        });
      } catch (error) {
        if (sqlConflict(error)) return { status: "conflict" };
        throw error;
      }
    },
    async exportPath(input: EditorIdentity & { pathId: string }): Promise<GuidedV2StorageResult<{ package: RoutePackage; bindings: GuidedV2Bindings }>> {
      const read = await this.getEditorPath({ ...input, enforceAccess: true });
      if (read.status !== "success") return read;
      return { status: "success", value: { package: read.value.definition, bindings: read.value.bindings } };
    },
    async createDraft(input: {
      actorUserId: string;
      canCreate: boolean; canEditAll?: boolean; idempotencyKey?: string; enforceAccess?: boolean;
      package: unknown;
      bindings: unknown;
    }): Promise<GuidedV2StorageResult<V2BoundRouteDefinition>> {
      if (!input.canCreate) return { status: "forbidden" };
      const prepared = prepareGuidedV2Draft(input.package, input.bindings);
      if (prepared.status === "invalid") return prepared;
      try {
        return await database.transaction().execute(async (transaction) => {
          if (input.idempotencyKey && !(await v2LockActor(transaction, input.actorUserId))) return { status: "not_found" };
          if (input.enforceAccess) {
            const issues = await validateImportCatalog(transaction, prepared.value.definition, prepared.value.bindings, input.actorUserId, input.canEditAll === true, options.assetStorage);
            if (issues.length) return { status: "invalid", issues };
          }
          return editorReceipt(transaction, input.actorUserId, input.idempotencyKey, { operation: "editorCreate", input }, async () => {
          const topic = await transaction.selectFrom("content_items").select("id")
            .where("id", "=", prepared.value.bindings.topicContentId)
            .where("kind", "=", "topic").executeTakeFirst();
          if (!topic) return { status: "not_found" as const };
          return insertEditorDraft(transaction, prepared.value, input.actorUserId);
          });
        });
      } catch (error) {
        if (sqlConflict(error)) return { status: "conflict" };
        throw error;
      }
    },

    async getEditorPath(input: EditorIdentity & { pathId: string; enforceAccess?: boolean }): Promise<GuidedV2StorageResult<V2BoundRouteDefinition>> {
      if (!input.canEdit) return { status: "forbidden" };
      return database.transaction().execute(async (transaction) => {
        const path = await transaction.selectFrom("learning_paths").selectAll()
          .where("id", "=", input.pathId).forShare().executeTakeFirst();
        if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" };
        const version = await transaction.selectFrom("learning_path_versions").selectAll()
          .where("path_id", "=", path.id).orderBy("version_number", "desc")
          .forShare().executeTakeFirst();
        if (!version || version.policy_version !== "guided-v2.0") return { status: "not_found" };
        const value = await boundDefinition(transaction, path, version);
        if (input.enforceAccess) {
          const issues = await validateImportCatalog(transaction, value.definition, value.bindings, input.actorUserId, input.canEditAll, options.assetStorage);
          // A retired recommendation must remain removable by the editor.
          const blocked = issues.filter(issue => !issue.path.startsWith("/concepts/"));
          if (blocked.length) return { status: "invalid", issues: blocked };
        }
        return { status: "success", value };
      });
    },

    async saveDraft(input: EditorIdentity & {
      pathId: string; idempotencyKey?: string; enforceAccess?: boolean;
      expectedVersion: number;
      package: unknown;
      bindings: unknown;
    }): Promise<GuidedV2StorageResult<V2BoundRouteDefinition>> {
      if (!input.canEdit) return { status: "forbidden" };
      const prepared = prepareGuidedV2Draft(input.package, input.bindings);
      if (prepared.status === "invalid") return prepared;
      try {
        return await database.transaction().execute(async (transaction) => {
          if (input.idempotencyKey && !(await v2LockActor(transaction, input.actorUserId))) return { status: "not_found" };
          const path = await transaction.selectFrom("learning_paths").selectAll()
            .where("id", "=", input.pathId).forUpdate().executeTakeFirst();
          if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" as const };
          if (path.trashed_at) return { status: "conflict" as const };
          if (input.enforceAccess) {
            const issues = await validateImportCatalog(transaction, prepared.value.definition, prepared.value.bindings, input.actorUserId, input.canEditAll, options.assetStorage);
            if (issues.length) return { status: "invalid", issues };
          }
          return editorReceipt<V2BoundRouteDefinition>(transaction, input.actorUserId, input.idempotencyKey, { operation: "editorPatch", input }, async () => {
            const version = await latestVersion(transaction, path.id);
            if (!version || version.policy_version !== "guided-v2.0") return { status: "not_found" as const };
            if (version.status !== "draft" && version.status !== "changes_requested") return { status: "conflict" as const };
            if (version.edit_version !== input.expectedVersion) return { status: "version_conflict" as const };
            const topic = await transaction.selectFrom("content_items").select("id")
              .where("id", "=", prepared.value.bindings.topicContentId)
              .where("kind", "=", "topic").executeTakeFirst();
            if (!topic) return { status: "not_found" as const };
            const nextVersion = await transaction.updateTable("learning_path_versions").set({
              edit_version: sql<number>`edit_version + 1`,
              definition_v2_json: JSON.parse(prepared.value.canonicalJson) as JsonValue,
              status: "draft",
            }).where("id", "=", version.id).where("edit_version", "=", input.expectedVersion)
              .returningAll().executeTakeFirst();
            if (!nextVersion) return { status: "version_conflict" as const };
            const route = prepared.value.definition.route;
            const nextPath = await transaction.updateTable("learning_paths").set({
              topic_content_id: topic.id,
              slug: route.slug,
              title: route.title,
              summary: route.summary,
              cover_asset_id: null,
              cover_key: route.coverKey,
            }).where("id", "=", path.id).returningAll().executeTakeFirstOrThrow();
            await transaction.deleteFrom("learning_v2_bindings")
              .where("path_version_id", "=", version.id).execute();
            await insertBindings(transaction, version.id, prepared.value);
            await v2Audit(transaction).insertInto("guided_v2_audit").values({
              action: "learning_path_v2_updated",
              actor_user_id: input.actorUserId,
              target_type: "learning_path",
              target_id: path.id,
              metadata: { versionId: version.id, editVersion: nextVersion.edit_version, contentHash: prepared.value.contentHash },
            }).execute();
            return { status: "success" as const, value: await boundDefinition(transaction, nextPath, nextVersion) };
          });
        });
      } catch (error) {
        if (sqlConflict(error)) return { status: "conflict" };
        throw error;
      }
    },

    async previewPath(input: EditorIdentity & { pathId: string; package: unknown; bindings: unknown; idempotencyKey: string }): Promise<GuidedV2StorageResult<unknown>> {
      if (!input.canEdit) return { status: "forbidden" };
      const parsed = parseRouteImport(input.package);
      if (parsed.status !== "success") return { status: "invalid", issues: parsed.status === "invalid" ? parsed.issues : [] };
      const prepared = prepareGuidedV2Draft(parsed.definition, input.bindings);
      if (prepared.status === "invalid") return prepared;
      return database.transaction().execute(async (transaction) => {
        if (!(await v2LockActor(transaction, input.actorUserId))) return { status: "not_found" };
        const path = await transaction.selectFrom("learning_paths").selectAll().where("id", "=", input.pathId).forShare().executeTakeFirst();
        if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" };
        const version = await transaction.selectFrom("learning_path_versions").select("policy_version").where("path_id", "=", path.id).orderBy("version_number", "desc").executeTakeFirst();
        if (version?.policy_version !== "guided-v2.0") return { status: "not_found" };
        const issues = await validateImportCatalog(transaction, prepared.value.definition, prepared.value.bindings, input.actorUserId, input.canEditAll, options.assetStorage);
        if (issues.length) return { status: "invalid", issues };
        const prior = await transaction.selectFrom("learning_mutation_receipts").select("idempotency_key").where("user_id", "=", input.actorUserId).where("idempotency_key", "=", input.idempotencyKey).executeTakeFirst();
        if (!prior) {
          const count = await sql<{ n: string }>`select count(*)::text as n from public.learning_mutation_receipts where user_id = ${input.actorUserId}::uuid and created_at > now() - interval '10 minutes' and response_json->'value'->>'editorPreviewV2' = 'true'`.execute(transaction);
          if (Number(count.rows[0]?.n ?? 0) >= 30) return { status: "rate_limited" };
        }
        return editorReceipt(transaction, input.actorUserId, input.idempotencyKey, { operation: "editorPreview", input }, async () => {
          const reserved = new Set(prepared.value.definition.assessments.filter((a) => a.kind !== "checkpoint" && a.kind !== "diagnostic").flatMap((a) => a.candidateActivityKeys));
          const activity = prepared.value.definition.activities.find((a) => !reserved.has(a.key) && a.kind !== "case");
          return { status: "success", value: { editorPreviewV2: true, previewId: randomUUID(), activeActivity: activity ? toV2PublicActivity(activity) : null, issues: parsed.issues, expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString() } };
        });
      });
    },

    async previewImage(input: EditorIdentity & { pathId: string; package: unknown; bindings: unknown; activityKey: string; expectedVersion: number }): Promise<GuidedV2StorageResult<unknown>> {
      if (!input.canEdit) return { status: "forbidden" };
      const prepared = prepareGuidedV2Draft(input.package, input.bindings);
      if (prepared.status !== "success") return prepared;
      return database.transaction().execute(async transaction => {
        const path = await transaction.selectFrom("learning_paths").select("created_by").where("id", "=", input.pathId).forShare().executeTakeFirst();
        if (!path || !input.canEditAll && path.created_by !== input.actorUserId) return { status: "not_found" };
        const issues = await validateImportCatalog(transaction, prepared.value.definition, prepared.value.bindings, input.actorUserId, input.canEditAll, options.assetStorage);
        if (issues.length) return { status: "invalid", issues };
        const activity = prepared.value.definition.activities.find(item => item.key === input.activityKey);
        if (activity?.kind !== "image_target" && !(activity?.kind === "study" && activity.payload.assetKey)) return { status: "not_found" };
        const assetId = prepared.value.bindings.assets.find(item => item.key === activity.payload.assetKey)?.assetId;
        if (!assetId) return { status: "not_found" };
        const asset = await transaction.selectFrom("content_assets").selectAll().where("id", "=", assetId).forShare().executeTakeFirst();
        const storage = options.assetStorage;
        if (!storage || !asset || asset.status !== "ready" || asset.kind !== "image" || asset.storage_bucket !== storage.bucket || !["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(asset.mime_type)) return { status: "not_found" };
        const url = await storage.createDownloadUrl({ key: asset.storage_path, expiresInSeconds: 60 });
        return { status: "success", value: V2ImageResourceSchema.parse({ activityKey: activity.key, attemptVersion: input.expectedVersion, image: { assetKey: activity.payload.assetKey, url, alt: prepared.value.definition.assets.find(item => item.key === activity.payload.assetKey)?.alt ?? "", expiresAt: new Date((options.now?.() ?? new Date()).getTime() + 60000).toISOString() } }) };
      });
    },
    async convertV1(input: EditorIdentity & { pathId: string; expectedVersion: number; idempotencyKey: string }): Promise<GuidedV2StorageResult<unknown>> {
      if (!input.canEdit) return { status: "forbidden" };
      return database.transaction().execute(async (transaction) => {
        if (!(await v2LockActor(transaction, input.actorUserId))) return { status: "not_found" };
        const path = await transaction.selectFrom("learning_paths").selectAll().where("id", "=", input.pathId).forUpdate().executeTakeFirst();
        if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" };
        return editorReceipt(transaction, input.actorUserId, input.idempotencyKey, { operation: "convertV1", input }, async () => {
          const version = await latestVersion(transaction, path.id);
          if (!version || version.policy_version === "guided-v2.0") return { status: "conflict" };
          if (version.edit_version !== input.expectedVersion) return { status: "version_conflict" };
          return convertGuidedV1(transaction, path, version, input.actorUserId, input.canEditAll);
        });
      });
    },

    async validatePath(input: EditorIdentity & { pathId: string; expectedVersion: number; canPublish: boolean }) {
      if (!input.canEdit) return { status: "forbidden" as const };
      return database.transaction().execute(async (transaction) => {
        const path = await transaction.selectFrom("learning_paths").selectAll()
          .where("id", "=", input.pathId).forShare().executeTakeFirst();
        if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" as const };
        const version = await transaction.selectFrom("learning_path_versions").selectAll()
          .where("path_id", "=", path.id).orderBy("version_number", "desc").forShare().executeTakeFirst();
        if (!version || version.policy_version !== "guided-v2.0") return { status: "not_found" as const };
        if (version.edit_version !== input.expectedVersion) return { status: "version_conflict" as const };
        const route = await boundDefinition(transaction, path, version);
        const issues = await publicationIssues(transaction, route, input.actorUserId, input.canEditAll, input.canPublish, options.assetStorage);
        return { status: "success" as const, value: {
          issues, validatedEditVersion: version.edit_version,
          ready: !issues.some((issue) => issue.severity === "error"),
        } };
      });
    },

    async transitionPath(input: EditorIdentity & {
      pathId: string; expectedVersion: number; status: "in_review" | "changes_requested" | "approved" | "published" | "archived";
      canReview: boolean; canPublish: boolean; reviewNote: string | null;
    }): Promise<GuidedV2StorageResult<V2BoundRouteDefinition>> {
      if (!input.canEdit) return { status: "forbidden" };
      try {
        return await database.transaction().execute(async (transaction) => {
          const path = await transaction.selectFrom("learning_paths").selectAll()
            .where("id", "=", input.pathId).forUpdate().executeTakeFirst();
          if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" as const };
          const version = await latestVersion(transaction, path.id);
          if (!version || version.policy_version !== "guided-v2.0") return { status: "not_found" as const };
          if (version.edit_version !== input.expectedVersion) return { status: "version_conflict" as const };
          if (path.archived_at) return { status: "conflict" as const };
          if (!canTransitionLearningPath({
            actorUserId: input.actorUserId, canPublish: input.canPublish, canReview: input.canReview,
            createdBy: path.created_by, currentStatus: version.status,
            hasPublishedVersion: Boolean(path.published_version_id), targetStatus: input.status,
          })) return { status: "forbidden" as const };
          if (input.status === "archived") {
            const archived = await transaction.updateTable("learning_paths").set({ archived_at: options.now?.() ?? new Date() })
              .where("id", "=", path.id).returningAll().executeTakeFirstOrThrow();
            await v2Audit(transaction).insertInto("guided_v2_audit").values({
              action: "learning_path_v2_archived", actor_user_id: input.actorUserId,
              target_type: "learning_path", target_id: path.id,
              metadata: { versionId: version.id, reviewNote: input.reviewNote },
            }).execute();
            return { status: "success" as const, value: await boundDefinition(transaction, archived, version) };
          }
          const route = await boundDefinition(transaction, path, version);
          if (input.status === "in_review" || input.status === "approved") {
            const issues = [...validateRoutePackage(route.definition).issues,
              ...await validateImportCatalog(transaction, route.definition, route.bindings, input.actorUserId, input.canEditAll, options.assetStorage, input.status === "approved")];
            if (issues.some((issue) => issue.severity === "error")) return { status: "invalid" as const, issues };
          }
          if (input.status === "published") {
            const issues = await publicationIssues(transaction, route, input.actorUserId, input.canEditAll, input.canPublish, options.assetStorage);
            if (issues.some((issue) => issue.severity === "error")) return { status: "invalid" as const, issues };
          }
          const now = options.now?.() ?? new Date();
          const nextVersion = await transaction.updateTable("learning_path_versions").set({
            edit_version: version.edit_version + 1, status: input.status,
            published_at: input.status === "published" ? now : version.published_at,
            published_by: input.status === "published" ? input.actorUserId : version.published_by,
          }).where("id", "=", version.id).where("edit_version", "=", input.expectedVersion)
            .returningAll().executeTakeFirst();
          if (!nextVersion) return { status: "version_conflict" as const };
          const nextPath = input.status === "published"
            ? await transaction.updateTable("learning_paths").set({ published_version_id: version.id })
              .where("id", "=", path.id).returningAll().executeTakeFirstOrThrow()
            : path;
          await v2Audit(transaction).insertInto("guided_v2_audit").values({
            action: `learning_path_v2_${input.status}`, actor_user_id: input.actorUserId,
            target_type: "learning_path", target_id: path.id,
            metadata: { versionId: version.id, editVersion: nextVersion.edit_version,
              contentHash: route.contentHash, reviewNote: input.reviewNote },
          }).execute();
          return { status: "success" as const, value: await boundDefinition(transaction, nextPath, nextVersion) };
        });
      } catch (error) {
        if (sqlConflict(error)) return { status: "conflict" };
        throw error;
      }
    },

    async createVersion(input: EditorIdentity & { pathId: string; expectedVersion: number; releaseNotes: string | null }): Promise<GuidedV2StorageResult<GuidedV2DraftReceipt>> {
      if (!input.canEdit) return { status: "forbidden" };
      try {
        return await database.transaction().execute(async (transaction) => {
          const path = await transaction.selectFrom("learning_paths").selectAll()
            .where("id", "=", input.pathId).forUpdate().executeTakeFirst();
          if (!path || (!input.canEditAll && path.created_by !== input.actorUserId)) return { status: "not_found" as const };
          const source = await latestVersion(transaction, path.id);
          if (!source || source.policy_version !== "guided-v2.0") return { status: "not_found" as const };
          if (source.edit_version !== input.expectedVersion) return { status: "version_conflict" as const };
          if (source.status !== "published" || path.trashed_at || path.published_version_id !== source.id) return { status: "conflict" as const };
          const created = await transaction.insertInto("learning_path_versions").values({
            path_id: path.id, version_number: source.version_number + 1, policy_version: source.policy_version,
            policy_json: source.policy_json, definition_v2_json: source.definition_v2_json,
            release_notes: input.releaseNotes ?? "",
          }).returningAll().executeTakeFirstOrThrow();
          const bindings = await transaction.selectFrom("learning_v2_bindings").selectAll()
            .where("path_version_id", "=", source.id).execute();
          if (bindings.length) await transaction.insertInto("learning_v2_bindings").values(bindings.map((binding) => ({
            path_version_id: created.id, local_key: binding.local_key, kind: binding.kind,
            topic_content_id: binding.topic_content_id, source_content_id: binding.source_content_id,
            resource_revision_id: binding.resource_revision_id, asset_id: binding.asset_id,
            document_sha256: binding.document_sha256, asset_sha256: binding.asset_sha256,
            rights_status: binding.rights_status, rights_credit: binding.rights_credit,
          }))).execute();
          await v2Audit(transaction).insertInto("guided_v2_audit").values({
            action: "learning_path_v2_version_created", actor_user_id: input.actorUserId,
            target_type: "learning_path", target_id: path.id,
            metadata: { sourceVersionId: source.id, versionId: created.id, releaseNotes: input.releaseNotes },
          }).execute();
          return { status: "success" as const, value: {
            pathId: path.id, pathVersionId: created.id, editVersion: created.edit_version, status: "draft" as const,
          } };
        });
      } catch (error) {
        if (sqlConflict(error)) return { status: "conflict" };
        throw error;
      }
    },
  };
}

export type GuidedV2AttemptResult<T> = { status: "success"; value: T }
  | { status: "forbidden" | "not_found" | "conflict" | "active_attempt" | "version_conflict" | "access_revoked" | "idempotency_conflict" | "invalid_answer" };

type AttemptRow = Selectable<CediahDatabase["learning_v2_attempts"]>;

export async function v2Receipt<T>(transaction: Tx, userId: string, idempotencyKey: string, request: unknown,
  mutate: () => Promise<GuidedV2AttemptResult<T>>,
  replayGuard?: (value: T) => Promise<"access_revoked" | "not_found" | "conflict" | null>,
): Promise<GuidedV2AttemptResult<T>> {
  const requestHash = hashLearningSnapshot(request);
  const inserted = await transaction.insertInto("learning_mutation_receipts").values({
    user_id: userId, idempotency_key: idempotencyKey, request_hash: requestHash,
    response_json: null, http_status: null,
  }).onConflict((conflict) => conflict.columns(["user_id", "idempotency_key"]).doNothing())
    .returning("idempotency_key").executeTakeFirst();
  if (!inserted) {
    const receipt = await transaction.selectFrom("learning_mutation_receipts")
      .select(["request_hash", "response_json"]).where("user_id", "=", userId)
      .where("idempotency_key", "=", idempotencyKey).forUpdate().executeTakeFirstOrThrow();
    if (receipt.request_hash !== requestHash) return { status: "idempotency_conflict" };
    if (!receipt.response_json || typeof receipt.response_json !== "object" || Array.isArray(receipt.response_json)) {
      return { status: "conflict" };
    }
    const stored = receipt.response_json as GuidedV2AttemptResult<T>;
    if (stored.status === "success" && replayGuard) {
      const blocked = await replayGuard(stored.value);
      if (blocked) return { status: blocked };
    }
    await transaction.updateTable("learning_mutation_receipts").set({
      replay_count: sql<number>`replay_count + 1`, last_replayed_at: sql<Date>`now()`,
    }).where("user_id", "=", userId).where("idempotency_key", "=", idempotencyKey).execute();
    return stored;
  }
  const result = await mutate();
  const httpStatus = result.status === "success" ? 200 : result.status === "not_found" ? 404
    : result.status === "forbidden" ? 403 : result.status === "invalid_answer" ? 400 : 409;
  await transaction.updateTable("learning_mutation_receipts").set({
    response_json: result as JsonValue, http_status: httpStatus,
  }).where("user_id", "=", userId).where("idempotency_key", "=", idempotencyKey).executeTakeFirstOrThrow();
  return result;
}

export async function v2ContentAvailable(transaction: Tx, pathVersionId: string,
  loaded?: { pathVersionId: string; definition: RoutePackage }): Promise<boolean> {
  // Reuse only a definition read and parsed in this transaction for this version.
  // Resource status and catalog locks are still checked on every operation.
  let definition = loaded?.pathVersionId === pathVersionId ? loaded.definition : undefined;
  if (!definition) {
    const version = await transaction.selectFrom("learning_path_versions").select("definition_v2_json")
      .where("id", "=", pathVersionId).executeTakeFirst();
    const parsed = RoutePackageSchema.safeParse(version?.definition_v2_json);
    if (!parsed.success) return false;
    definition = parsed.data;
  }
  const bindings = await transaction.selectFrom("learning_v2_bindings").selectAll()
    .where("path_version_id", "=", pathVersionId).orderBy("kind").orderBy("local_key").execute();
  if (!bindings.some((binding) => binding.kind === "topic" && binding.local_key === "topic")
    || definition.sources.some((source) => source.kind === "guide"
      && !bindings.some((binding) => binding.kind === "source" && binding.local_key === source.key && binding.resource_revision_id))
    || definition.assets.some((asset) => !bindings.some((binding) =>
      binding.kind === "asset" && binding.local_key === asset.key && binding.asset_id))) return false;
  const checks: { kind: "topic" | "source" | "asset"; id: string }[] = [];
  for (const binding of bindings) {
    const id = binding.kind === "topic" ? binding.topic_content_id
      : binding.kind === "asset" ? binding.asset_id : binding.resource_revision_id;
    if (!id) { if (binding.kind !== "source") return false; continue; }
    checks.push({ kind: binding.kind, id });
  }
  const kinds = checks.map(check => check.kind), ids = checks.map(check => check.id);
  // Preserve binding order and every original SHARE lock. The status SELECT is
  // a separate statement AFTER locks finish, so a waited-on revocation is seen.
  await sql`select private.lock_guided_v2_catalog(resource.kind, resource.id)
    from unnest(${kinds}::text[], ${ids}::uuid[]) with ordinality as resource(kind, id, ordinal)
    order by resource.ordinal`.execute(transaction);
  const result = await sql<{ available: boolean }>`
    select case resource.kind
      when 'topic' then exists(select 1 from content_items item where item.id=resource.id
        and item.kind='topic' and item.status='published' and item.catalog_visibility='catalog')
      when 'source' then exists(select 1 from learning_resource_revisions revision
        join learning_resources source on source.id=revision.resource_id
        join content_items item on item.id=source.source_content_id
        where revision.id=resource.id and source.retired_at is null
          and item.status='published' and item.catalog_visibility='catalog')
      when 'asset' then exists(select 1 from content_assets asset
        join content_items item on item.id=asset.content_item_id
        where asset.id=resource.id and asset.status='ready'
          and item.status='published' and item.catalog_visibility='catalog')
      else false end as available
    from unnest(${kinds}::text[], ${ids}::uuid[]) as resource(kind,id)`.execute(transaction);
  return result.rows.every(row => row.available);
}

async function v2AttemptManifestFromRow(transaction: Tx, row: AttemptRow,
  loaded?: { pathVersionId: string; definition: RoutePackage }): Promise<V2AttemptManifest | null> {
  const snapshot = parseGuidedV2AttemptSnapshot(row.snapshot_json);
  if (!snapshot || snapshot.pathVersionId !== row.path_version_id) return null;
  const resume = parseGuidedV2AttemptResume(row.resume_json, snapshot);
  if (!resume) return null;
  const rows = await transaction.selectFrom("learning_v2_responses")
    .select(["activity_key", "answer_json", "accepted_at", "grading_json", "grading_source", "assisted", "score01"])
    .where("attempt_id", "=", row.id).orderBy("accepted_at").orderBy("id").execute();
  const responses = rows.map((response) => {
    const grading = response.grading_json as Partial<BasicGradingResult>;
    const feedback = grading && "feedback" in grading && grading.feedback && typeof grading.feedback === "object"
      ? grading.feedback : null;
    return { activityKey: response.activity_key, answer: response.answer_json, acceptedAt: response.accepted_at,
      gradingSource: response.grading_source, assisted: response.assisted,
      score01: response.score01, explanation: feedback?.explanation ?? "", commonError: feedback?.commonError ?? "",
      ...(feedback?.partialScore01 === undefined ? {} : { partialScore01: feedback.partialScore01 }) };
  });
  let definition = loaded?.pathVersionId === row.path_version_id ? loaded.definition : undefined;
  if (!definition) {
    const version = await transaction.selectFrom("learning_path_versions").select("definition_v2_json")
      .where("id", "=", row.path_version_id).executeTakeFirst();
    const parsed = RoutePackageSchema.safeParse(version?.definition_v2_json);
    if (!parsed.success) return null;
    definition = parsed.data;
  }
  const rewards = await transaction.selectFrom("learning_rewards as reward").innerJoin("learning_events as event", "event.id", "reward.event_id")
    .select(sql<string>`coalesce(sum(reward.xp),0)::text`.as("xp")).where("reward.user_id", "=", row.user_id)
    .where(sql<string>`event.payload_json->>'v2AttemptId'`, "=", row.id).executeTakeFirstOrThrow();
  return guidedV2AttemptManifest({ attemptId: row.id, enrollmentId: row.enrollment_id,
    earnedXp: Number(rewards.xp),
    pathVersionId: row.path_version_id, purpose: row.purpose, rowVersion: row.row_version,
    status: row.status, snapshot, resume, responses, sources: definition.sources });
}

async function v2AuthorizedAttempt(transaction: Tx, userId: string, attemptId: string, lock: boolean, loaded?: LoadedDefinition,
  readDefinition?: GuidedV2DefinitionReader): Promise<
  | { status: "success"; row: AttemptRow; snapshot: GuidedV2AttemptSnapshot; resume: GuidedV2AttemptResume;
      pathVersionId: string; definition: RoutePackage }
  | { status: "not_found" | "access_revoked" | "conflict" }
> {
  const query = transaction.selectFrom("learning_v2_attempts as attempt")
    .leftJoin("learning_enrollments as enrollment", join => join.onRef("enrollment.id", "=", "attempt.enrollment_id")
      .on("enrollment.user_id", "=", userId))
    .leftJoin("learning_path_versions as version", "version.id", "attempt.path_version_id")
    .selectAll("attempt").select(["enrollment.status as enrollmentStatus", "enrollment.path_version_id as enrollmentVersionId",
      "version.id as versionId", "version.policy_version as versionPolicy", "version.status as versionStatus", "version.edit_version as versionEdit"])
    .select(sql<string | null>`version.updated_at::text`.as("versionUpdatedAt"))
    .where("attempt.id", "=", attemptId).where("attempt.user_id", "=", userId);
  // Lock only the attempt, exactly as before; nullable joins preserve the
  // distinction between an absent attempt and a revoked/missing enrollment.
  const joined = await (lock ? query.forUpdate("attempt") : query).executeTakeFirst();
  if (!joined) return { status: "not_found" };
  const { enrollmentStatus, enrollmentVersionId, versionId, versionPolicy, versionStatus, versionEdit, versionUpdatedAt, ...row } = joined;
  if (enrollmentStatus !== "active" || enrollmentVersionId !== row.path_version_id) {
    if (lock) await v2PauseRevoked(transaction, userId, attemptId);
    return { status: "access_revoked" };
  }
  // Published definitions are immutable. An HTTP operation can reuse its own
  // authorized read across transactions, while rechecking enrollment/catalog.
  const metadata: GuidedV2DefinitionMetadata | null = versionId && versionPolicy && versionStatus && versionEdit !== null && versionUpdatedAt
    ? { id: versionId, policy_version: versionPolicy, status: versionStatus, edit_version: versionEdit, updatedAt: versionUpdatedAt } : null;
  const parsed = loaded?.pathVersionId === row.path_version_id ? { success: true as const, data: loaded.definition }
    : readDefinition ? { success: true as const, data: await readDefinition(transaction, row.path_version_id, metadata) }
      : RoutePackageSchema.safeParse((await transaction.selectFrom("learning_path_versions").select("definition_v2_json")
        .where("id", "=", row.path_version_id).executeTakeFirst())?.definition_v2_json);
  if (!parsed.success || !parsed.data || !(await v2ContentAvailable(transaction, row.path_version_id, { pathVersionId: row.path_version_id, definition: parsed.data }))) {
    if (lock) await v2PauseRevoked(transaction, userId, attemptId);
    return { status: "access_revoked" };
  }
  const snapshot = parseGuidedV2AttemptSnapshot(row.snapshot_json);
  const resume = snapshot && parseGuidedV2AttemptResume(row.resume_json, snapshot);
  if (!snapshot || !resume || snapshot.pathVersionId !== row.path_version_id) return { status: "conflict" };
  return { status: "success", row, snapshot, resume, pathVersionId: row.path_version_id, definition: parsed.data };
}

async function v2PauseRevoked(transaction: Tx, userId: string, attemptId: string): Promise<void> {
  await transaction.updateTable("learning_v2_attempts").set({
    status: "paused", row_version: sql<number>`row_version + 1`, updated_at: sql<Date>`now()`,
  }).where("id", "=", attemptId).where("user_id", "=", userId).where("status", "=", "in_progress").execute();
}

async function v2ReplayAvailability(transaction: Tx, userId: string, attemptId: string, readDefinition?: GuidedV2DefinitionReader): Promise<"access_revoked" | "not_found" | "conflict" | null> {
  const authorized = await v2AuthorizedAttempt(transaction, userId, attemptId, true, undefined, readDefinition);
  if (authorized.status === "access_revoked") await v2PauseRevoked(transaction, userId, attemptId);
  return authorized.status === "success" ? null : authorized.status;
}

function v2HelpText(activity: RouteActivity, kind: "hint" | "source" | "reveal", definition: RoutePackage): string {
  if (kind === "hint") return activity.hints.find((hint) => hint.trim()) ?? "";
  if (kind === "source") {
    const source = definition.sources.find((item) => activity.sourceKeys.includes(item.key));
    return source?.excerpt ?? "La fuente vinculada no tiene un fragmento disponible.";
  }
  if (activity.kind === "constructed_response" || activity.kind === "short_answer") return activity.payload.modelAnswer;
  return activity.feedback.explanation;
}

export type GuidedV2ResponseReceipt = {
  accepted: boolean;
  feedback: { explanation: string; commonError: string; score01: number | null; sources?: V2FeedbackSource[]; partialScore01?: number };
  attempt: V2AttemptManifest;
};

export type GuidedV2EvidenceReadFacts = {
  events: Pick<Selectable<CediahDatabase["learning_events"]>, "id" | "user_id" | "enrollment_id" | "event_type"
    | "semantic_key" | "occurred_at" | "policy_version" | "payload_json">[];
  snapshots: Map<string, GuidedV2AttemptSnapshot | null>;
  reviews: Selectable<CediahDatabase["learning_v2_review_state"]>[];
};

type JsonDateRow<Row> = { [Key in keyof Row]: Row[Key] extends Date ? string : Row[Key] extends Date | null ? string | null : Row[Key] };
type GuidedV2SourceFacts = Awaited<ReturnType<typeof readUpgradeEvidence>> & { events: GuidedV2EvidenceReadFacts["events"] };

/** Read once under the actor lock or in a read-only repeatable snapshot. */
export async function readGuidedV2SourceFacts(transaction: Tx, userId: string, enrollmentId: string,
  pathVersionId: string): Promise<GuidedV2SourceFacts> {
  const versions = await upgradeEvidenceVersions(transaction, enrollmentId, pathVersionId);
  const versionIds = [...versions.keys()];
  const result = await sql<{
    attempts: JsonDateRow<GuidedV2SourceFacts["attempts"][number]>[];
    responses: JsonDateRow<GuidedV2SourceFacts["responses"][number]>[];
    events: JsonDateRow<GuidedV2EvidenceReadFacts["events"][number]>[];
  }>`select
    coalesce((select jsonb_agg(to_jsonb(fact) order by fact.created_at) from
      (select id,path_version_id,purpose,snapshot_json,status,started_at,submitted_at,created_at
       from learning_v2_attempts where user_id=${userId}::uuid and enrollment_id=${enrollmentId}::uuid
        and path_version_id=any(${versionIds}::uuid[])) fact), '[]'::jsonb) as attempts,
    coalesce((select jsonb_agg(to_jsonb(fact)) from
      (select id,attempt_id,path_version_id,activity_key,objective_key,equivalence_key,item_revision_hash,
        modality,purpose,answer_json,grading_json,grading_source,assisted,novel_at_presentation,score01,accepted_at
       from learning_v2_responses where user_id=${userId}::uuid and enrollment_id=${enrollmentId}::uuid
        and path_version_id=any(${versionIds}::uuid[])) fact), '[]'::jsonb) as responses,
    coalesce((select jsonb_agg(to_jsonb(event) order by event.occurred_at,event.id) from
      (select id,user_id,enrollment_id,event_type,semantic_key,occurred_at,policy_version,payload_json
        from learning_events where user_id=${userId}::uuid and enrollment_id=${enrollmentId}::uuid
          and policy_version='guided-v2.0') event), '[]'::jsonb) as events`.execute(transaction);
  const row = result.rows[0]!;
  const attempts = row.attempts.map(attempt => ({ ...attempt, started_at: new Date(attempt.started_at),
    submitted_at: attempt.submitted_at ? new Date(attempt.submitted_at) : null, created_at: new Date(attempt.created_at) }));
  const responses = row.responses.filter(response => acceptsUpgradeFact(versions, response.path_version_id, response.objective_key))
    .map(response => ({ ...response, accepted_at: new Date(response.accepted_at) }));
  const events = row.events.map(event => ({ ...event, occurred_at: new Date(event.occurred_at) }));
  return { versions, attempts, responses, events };
}

function replayEvidence(definition: RoutePackage, pathVersionId: string, facts: GuidedV2SourceFacts, readSnapshot?: GuidedV2SnapshotReader) {
  const { attempts, responses, versions, events } = facts;
  // Index only this operation's freshly read facts. Keep the first-match and
  // source-order semantics of the former repeated array searches.
  const responsesByAttempt = new Map<string, typeof responses>();
  const storedByAttempt = new Map<string, Map<string, typeof responses[number]>>();
  const responsesById = new Map(responses.map(response => [response.id, response]));
  const inheritedResponseTimes = new Map<string, Set<string>>();
  for (const response of responses) {
    const group = responsesByAttempt.get(response.attempt_id) ?? [];
    group.push(response); responsesByAttempt.set(response.attempt_id, group);
    const byKey = storedByAttempt.get(response.attempt_id) ?? new Map<string, typeof response>();
    if (!byKey.has(response.activity_key)) byKey.set(response.activity_key, response);
    storedByAttempt.set(response.attempt_id, byKey);
    if (response.path_version_id !== pathVersionId) {
      const times = inheritedResponseTimes.get(response.objective_key) ?? new Set<string>();
      times.add(response.accepted_at.toISOString()); inheritedResponseTimes.set(response.objective_key, times);
    }
  }
  const snapshots = new Map(attempts.map((attempt) => [attempt.id, readSnapshot
    ? readSnapshot(attempt.id, attempt.snapshot_json) : parseGuidedV2AttemptSnapshot(attempt.snapshot_json)]));
  const responseEvents = new Map<string, typeof events[number]>();
  const timeline: GuidedV2EvidenceEvent[] = [];
  for (const event of events) {
    const payload = event.payload_json;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
    if (event.event_type === "response_accepted" && typeof payload.responseId === "string") responseEvents.set(payload.responseId, event);
    if (event.event_type === "activity_completed" && payload.state === "dispensed"
      && payload.pathVersionId === pathVersionId && typeof payload.activityKey === "string" && typeof payload.reason === "string") {
      timeline.push({ kind: "dispense", id: event.id, semanticKey: event.semantic_key,
        at: event.occurred_at.toISOString(), activityKey: payload.activityKey, reason: payload.reason });
    }
    const snapshot = typeof payload.v2AttemptId === "string" ? snapshots.get(payload.v2AttemptId) : null;
    if (!snapshot) continue;
    const activityKey = typeof payload.activityKey === "string" ? payload.activityKey : snapshot.orderedKeys[0];
    const eventActivity = snapshot.activities.find(activity => activity.key === activityKey);
    if (!activityKey || !eventActivity || !acceptsUpgradeFact(versions, snapshot.pathVersionId, eventActivity.objectiveKey)) continue;
    if (event.event_type === "activity_presented" || event.event_type === "help_requested") {
      timeline.push({ id: event.id, semanticKey: event.semantic_key, at: event.occurred_at.toISOString(), activityKey,
        ...(event.event_type === "help_requested" && payload.kind === "reveal"
          ? { kind: "reveal" as const } : { kind: "interaction" as const, assisted: event.event_type === "help_requested" }) });
    }
  }
  for (const response of responses) {
    const snapshot = snapshots.get(response.attempt_id);
    const activity = snapshot?.activities.find((item) => item.key === response.activity_key);
    if (!snapshot || !activity) continue;
    const assessment = snapshot.target.kind === "assessment"
      ? definition.assessments.find((item) => item.key === snapshot.target.key) : null;
    const authorizedUse = snapshot.target.kind === "review"
      ? ["learning", "gate"].includes(activity.use)
      : snapshot.target.kind === "assessment" ? Boolean(assessment)
        : ["learning", "gate"].includes(activity.use);
    const grading = response.grading_json;
    const responseKey = grading && typeof grading === "object" && !Array.isArray(grading)
      && typeof grading.responseKey === "string" ? grading.responseKey : null;
    const event = responseEvents.get(response.id);
    timeline.push({ kind: "response", id: event?.id ?? response.id,
      semanticKey: `v2-response:${response.attempt_id}:${response.activity_key}`, at: response.accepted_at.toISOString(),
      attemptId: response.attempt_id, activityKey: response.activity_key, objectiveKey: response.objective_key,
      equivalenceKey: response.equivalence_key, phase: activity.phase, modality: response.modality,
      purpose: assessment?.kind === "diagnostic" ? "diagnostic" : response.purpose,
      gradingSource: response.grading_source, score01: response.score01, responseKey, assisted: response.assisted,
      valid: authorizedUse && acceptsUpgradeFact(versions, snapshot.pathVersionId, response.objective_key)
        && snapshot.orderedKeys.includes(response.activity_key)
        && response.item_revision_hash === guidedV2ItemRevisionHash(activity) });
  }
  for (const attempt of attempts.filter((item) => item.status === "completed" && item.submitted_at)) {
    const snapshot = snapshots.get(attempt.id);
    if (!snapshot || snapshot.pathVersionId !== pathVersionId || snapshot.target.kind !== "assessment") continue;
    const assessment = definition.assessments.find((item) => item.key === snapshot.target.key && item.kind === "final");
    if (!assessment) continue;
    const answers = responsesByAttempt.get(attempt.id) ?? [];
    timeline.push({ kind: "final", id: events.find((event) => event.semantic_key === `v2-complete:${attempt.id}`)?.id ?? attempt.id,
      semanticKey: `v2-complete:${attempt.id}`, at: attempt.submitted_at!.toISOString(),
      assessmentKey: assessment.key, attemptId: attempt.id,
      valid: snapshot.pathVersionId === pathVersionId && snapshot.orderedKeys.every((key) => answers.some((response) => response.activity_key === key)),
      answers: answers.map((response) => ({ objectiveKey: response.objective_key, score01: response.score01,
        gradingSource: response.grading_source, assisted: response.assisted })) });
  }
  return { achievements: rebuildGuidedV2Evidence(definition, timeline), timeline, snapshots, storedByAttempt, responsesById, inheritedResponseTimes };
}

/** Source facts are append-only responses and semantic events, never the derived cache. */
export async function v2RebuildEvidence(transaction: Tx, userId: string, enrollmentId: string, pathVersionId: string, now: Date,
  options: { persist?: boolean; award?: boolean; readSnapshot?: GuidedV2SnapshotReader; onReadFacts?: (facts: GuidedV2EvidenceReadFacts) => void;
    definition?: { pathVersionId: string; definition: RoutePackage }; loaded?: {
    userId: string; enrollmentId: string; pathVersionId: string; definition: RoutePackage;
    facts: GuidedV2SourceFacts;
  } } = {}): Promise<GuidedV2EvidenceState> {
  // Caller may reuse facts only within the same actor-locked operation, before
  // any mutation. Mutation callers continue to read fresh append-only facts.
  const loaded = options.loaded?.userId === userId && options.loaded.enrollmentId === enrollmentId
    && options.loaded.pathVersionId === pathVersionId ? options.loaded : undefined;
  const definition = loaded?.definition ?? (options.definition?.pathVersionId === pathVersionId ? options.definition.definition : undefined)
    ?? RoutePackageSchema.parse((await transaction.selectFrom("learning_path_versions")
    .select("definition_v2_json").where("id", "=", pathVersionId).executeTakeFirstOrThrow()).definition_v2_json);
  const facts = loaded?.facts ?? await readGuidedV2SourceFacts(transaction, userId, enrollmentId, pathVersionId);
  const { attempts, events } = facts;
  const { achievements, timeline, snapshots, storedByAttempt, responsesById, inheritedResponseTimes } =
    replayEvidence(definition, pathVersionId, facts, options.readSnapshot);
  const factsByObjective = new Map<string, Extract<GuidedV2EvidenceEvent, { kind: "response" }>[]>();
  for (const event of timeline) if (event.kind === "response") {
    const facts = factsByObjective.get(event.objectiveKey) ?? [];
    facts.push(event); factsByObjective.set(event.objectiveKey, facts);
  }
  const reviewRows = await transaction.selectFrom("learning_v2_review_state").selectAll()
    .select(sql<boolean>`due_at <= ${now}`.as("dueNow"))
    .where("user_id", "=", userId).where("path_version_id", "=", pathVersionId)
    .orderBy("objective_key").forUpdate().execute();
  const currentReviews = new Map(reviewRows.map(row => [row.objective_key, row]));
  for (const objective of achievements.objectives) {
    let agenda: ReviewStateV2 | null = null;
    const history: ReviewResponseV2[] = [];
    const facts = [...(factsByObjective.get(objective.objectiveKey) ?? [])]
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
    for (const event of facts) {
      if (event.kind !== "response") continue;
      const stored = storedByAttempt.get(event.attemptId)!.get(event.activityKey)!;
      const answer = V2AnswerSchema.safeParse(stored.answer_json);
      const grading = stored.grading_json as BasicGradingResult;
      const partial = "feedback" in grading ? grading.feedback?.partialScore01 : undefined;
      const receipt: ReviewResponseV2 = { responseId: stored.id, sessionId: stored.attempt_id, acceptedAt: event.at,
        gradingSource: event.gradingSource,
        score01: event.gradingSource === "server" && partial !== undefined && partial > 0 && partial < 1 ? partial : event.score01,
        assisted: event.assisted || grading.status === "practice",
        selfRating: answer.success && "selfRating" in answer.data ? answer.data.selfRating ?? null : null,
        purpose: event.purpose, phase: event.phase, valid: event.valid };
      const next = scheduleReviewV2(agenda, receipt, history, objective.firstMasteredAt);
      if (next !== agenda) history.push(receipt);
      agenda = next;
    }
    if (!agenda || options.persist === false) continue;
    const values = {
      stage: agenda.stage, lapses: agenda.lapses, due_at: new Date(agenda.dueAt),
      // This FK is version-scoped. Preserve the original receipt in history rather
      // than inventing a response in the adopted version to satisfy the FK.
      last_applied_response_id: responsesById.get(agenda.lastAppliedResponseId ?? "")?.path_version_id === pathVersionId ? agenda.lastAppliedResponseId : null,
      last_extended_at: agenda.lastExtendedAt ? new Date(agenda.lastExtendedAt) : null,
      retention7_due_at: agenda.retention7DueAt ? new Date(agenda.retention7DueAt) : null,
      retention7_accepted_at: agenda.retention7AcceptedAt ? new Date(agenda.retention7AcceptedAt) : null,
      retention30_due_at: agenda.retention30DueAt ? new Date(agenda.retention30DueAt) : null,
      retention30_accepted_at: agenda.retention30AcceptedAt ? new Date(agenda.retention30AcceptedAt) : null,
    };
    const existing = currentReviews.get(objective.objectiveKey);
    if (existing && Object.entries(values).every(([key, value]) => {
      const current = existing[key as keyof typeof existing];
      return current instanceof Date && value instanceof Date ? current.getTime() === value.getTime() : current === value;
    })) continue;
    const updatedReview = await transaction.insertInto("learning_v2_review_state").values({
      user_id: userId, enrollment_id: enrollmentId, path_version_id: pathVersionId,
      objective_key: objective.objectiveKey, ...values, updated_at: now,
    }).onConflict((conflict) => conflict.columns(["user_id", "path_version_id", "objective_key"]).doUpdateSet({
      ...values, row_version: sql<number>`learning_v2_review_state.row_version + 1`, updated_at: now,
    })).returningAll().returning(sql<boolean>`due_at <= ${now}`.as("dueNow")).executeTakeFirstOrThrow();
    currentReviews.set(objective.objectiveKey, updatedReview);
    if (agenda.dueAt && agenda.lastAppliedResponseId) await v2MetricEvent(transaction, {
      userId, enrollmentId, pathVersionId, kind: "review_scheduled",
      semanticKey: `v2-schedule:${pathVersionId}:${objective.objectiveKey}:${agenda.lastAppliedResponseId}`,
      at: now, objective: { objectiveKey: objective.objectiveKey, dueAt: agenda.dueAt },
    });
  }
  // Return exact freshly locked/returned rows, in a stable order for replays.
  options.onReadFacts?.({ events, snapshots, reviews: [...currentReviews.values()]
    .sort((a,b) => a.objective_key.localeCompare(b.objective_key)) });
  // Due dates annotate the replay result; they never affect mastery or gates.
  // Both locked and newly written rows use the original PostgreSQL comparison,
  // retaining timestamp precision without a second round trip.
  const dueKeys = new Set([...currentReviews.values()]
    .filter(row => row.enrollment_id === enrollmentId && row.dueNow).map(row => row.objective_key));
  const state = { ...achievements, objectives: achievements.objectives.map((objective) => ({ ...objective, reviewDue: dueKeys.has(objective.objectiveKey) })) };
  if (options.persist === false) return state;
  const desired = state.objectives.map(objective => ({ objective_key: objective.objectiveKey,
    evidence_json: objective, error_json: { open: objective.openCriticalErrors },
    first_mastered_at: objective.firstMasteredAt, first_consolidated_at: objective.firstConsolidatedAt }));
  // Compare JSONB inside PostgreSQL and return only keys/booleans, while retaining
  // every original row lock in objective order. Date truncation matches the JS
  // driver's millisecond precision used by the previous comparison.
  const cached = await sql<{ objectiveKey: string; unchanged: boolean }>`
    select stored.objective_key as "objectiveKey",
      (stored.evidence_json is not distinct from expected.evidence_json
        and stored.error_json is not distinct from expected.error_json
        and date_trunc('milliseconds',stored.first_mastered_at) is not distinct from expected.first_mastered_at
        and date_trunc('milliseconds',stored.first_consolidated_at) is not distinct from expected.first_consolidated_at) as unchanged
    from learning_v2_objective_state stored
    left join jsonb_to_recordset(${JSON.stringify(desired)}::jsonb) as expected(objective_key text,
      evidence_json jsonb,error_json jsonb,first_mastered_at timestamptz,first_consolidated_at timestamptz)
      on expected.objective_key=stored.objective_key
    where stored.user_id=${userId}::uuid and stored.enrollment_id=${enrollmentId}::uuid and stored.path_version_id=${pathVersionId}::uuid
    order by stored.objective_key for update of stored`.execute(transaction);
  const unchanged = new Set(cached.rows.filter(row => row.unchanged).map(row => row.objectiveKey));
  const changedObjectives: Insertable<CediahDatabase["learning_v2_objective_state"]>[] = [];
  for (const objective of [...state.objectives].sort((a, b) => a.objectiveKey.localeCompare(b.objectiveKey))) {
    const error = { open: objective.openCriticalErrors };
    if (unchanged.has(objective.objectiveKey)) continue;
    changedObjectives.push({
      user_id: userId, enrollment_id: enrollmentId, path_version_id: pathVersionId, objective_key: objective.objectiveKey,
      evidence_json: objective as JsonValue, error_json: error as JsonValue,
      first_mastered_at: objective.firstMasteredAt ? new Date(objective.firstMasteredAt) : null,
      first_consolidated_at: objective.firstConsolidatedAt ? new Date(objective.firstConsolidatedAt) : null,
      updated_at: now,
    });
  }
  // One ordered write for all changed objectives, preserving the existing actor
  // lock, conflict keys, row-version increments and unchanged-row fast path.
  if (changedObjectives.length) await transaction.insertInto("learning_v2_objective_state").values(changedObjectives)
    .onConflict((conflict) => conflict.columns(["enrollment_id", "path_version_id", "objective_key"]).doUpdateSet({
      evidence_json: sql<JsonValue>`excluded.evidence_json`, error_json: sql<JsonValue>`excluded.error_json`,
      first_mastered_at: sql<Date | null>`excluded.first_mastered_at`,
      first_consolidated_at: sql<Date | null>`excluded.first_consolidated_at`,
      row_version: sql<number>`learning_v2_objective_state.row_version + 1`, updated_at: now,
    })).execute();
  const awards: Parameters<typeof awardObjectiveV2>[1][] = [];
  const attemptStatus = new Map(attempts.map(item => [item.id, item.status]));
  for (const objective of options.award === false ? [] : state.objectives) {
    const firstRecall = (factsByObjective.get(objective.objectiveKey) ?? []).filter((event) =>
      event.valid && !event.assisted && event.gradingSource === "server" && event.score01 === 1
      && event.phase === "retrieve" && event.purpose !== "diagnostic" && event.purpose !== "preview")
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))[0];
    for (const [kind, acceptedAt] of [
      ["v2_objective_recalled", firstRecall?.at],
      ["v2_objective_mastered", objective.firstMasteredAt],
      ["v2_objective_consolidated", objective.firstConsolidatedAt],
    ] as const) if (acceptedAt && !inheritedResponseTimes.get(objective.objectiveKey)?.has(acceptedAt)) {
      const source = (factsByObjective.get(objective.objectiveKey) ?? []).find(event => event.at === acceptedAt);
      // Reward changes must not reveal a protected assessment's item grading.
      if (source && snapshots.get(source.attemptId)?.target.kind === "assessment"
        && ["in_progress", "paused"].includes(attemptStatus.get(source.attemptId) ?? "")) continue;
      awards.push({ userId, enrollmentId, pathVersionId, objectiveKey: objective.objectiveKey, kind,
        acceptedAt: new Date(acceptedAt), attemptId: source?.attemptId });
    }
  }
  // Read completed event/reward pairs once in this actor-locked operation. Keep
  // the original award function for new awards and for incomplete pairs, so its
  // conflict handling and repair behavior remain authoritative.
  if (awards.length) {
    const keyOf = (award: typeof awards[number]) => `v2:${pathVersionId}:${award.objectiveKey}:${award.kind}`;
    const completed = await transaction.selectFrom("learning_rewards as reward")
      .innerJoin("learning_events as event", join => join.onRef("event.id", "=", "reward.event_id")
        .onRef("event.user_id", "=", "reward.user_id").onRef("event.semantic_key", "=", "reward.award_key"))
      .select("reward.award_key").where("reward.user_id", "=", userId)
      .where("reward.award_key", "in", awards.map(keyOf)).execute();
    const completedKeys = new Set(completed.map(row => row.award_key));
    for (const award of awards) if (!completedKeys.has(keyOf(award))) await awardObjectiveV2(transaction, award);
  }
  const recordedEvents = new Set(events.map(event => event.semantic_key));
  for (const kind of ["completed", "mastered", "consolidated"] as const) {
    const at = state.route[`${kind}At`];
    const semanticKey = `v2-route:${pathVersionId}:${kind}`;
    if (at && !recordedEvents.has(semanticKey)) await v2MetricEvent(transaction, { userId, enrollmentId, pathVersionId,
      kind: `route_${kind}`, semanticKey, at: new Date(at) });
  }
  return state;
}

/** Runtime mutations are deliberately separate from editorial storage. */
export function createPostgresGuidedV2AttemptService(database: DatabaseClient, options: {
  now?: () => Date;
  assetStorage?: Pick<S3ObjectStorage, "bucket" | "createDownloadUrl">;
  prepareSnapshot?: (transaction: Tx, input: { userId: string; enrollmentId: string; pathVersionId: string;
    target: GuidedV2AttemptTarget; definition: RoutePackage; at: Date }) => Promise<GuidedV2AttemptSnapshot | null>;
} = {}) {
  const now = () => options.now?.() ?? new Date();
  const readDefinition = createGuidedV2DefinitionReader(database);
  return {
    async image(input: { userId: string; attemptId: string; activityKey: string; expectedVersion: number }): Promise<GuidedV2AttemptResult<typeof V2ImageResourceSchema._output>> {
      return database.transaction().execute(async transaction => {
        const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true, undefined, readDefinition);
        if (authorized.status !== "success") return { status: authorized.status };
        const { row, snapshot, resume } = authorized;
        if (row.status !== "in_progress" || activeGuidedV2ActivityKey(snapshot, resume) !== input.activityKey) return { status: "conflict" };
        if (row.row_version !== input.expectedVersion) return { status: "version_conflict" };
        const activity = snapshot.activities.find(item => item.key === input.activityKey);
        if (activity?.kind !== "image_target" && !(activity?.kind === "study" && activity.payload.assetKey)) return { status: "conflict" };
        const version = await transaction.selectFrom("learning_path_versions").select("definition_v2_json").where("id", "=", row.path_version_id).executeTakeFirstOrThrow();
        const assetInfo = RoutePackageSchema.parse(version.definition_v2_json).assets.find(item => item.key === activity.payload.assetKey);
        const binding = await transaction.selectFrom("learning_v2_bindings").select("asset_id")
          .where("path_version_id", "=", row.path_version_id).where("kind", "=", "asset").where("local_key", "=", activity.payload.assetKey).executeTakeFirst();
        if (!assetInfo || assetInfo.mediaType !== "image" || !binding?.asset_id) return { status: "not_found" };
        const asset = await transaction.selectFrom("content_assets").select(["kind", "status", "storage_bucket", "storage_path", "mime_type"])
          .where("id", "=", binding.asset_id).executeTakeFirst();
        if (!asset || asset.kind !== "image" || asset.status !== "ready" || !options.assetStorage
          || asset.storage_bucket !== options.assetStorage.bucket || !["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(asset.mime_type)) return { status: "not_found" };
        const url = await options.assetStorage.createDownloadUrl({ key: asset.storage_path, expiresInSeconds: 60 });
        return { status: "success", value: V2ImageResourceSchema.parse({ activityKey: activity.key, attemptVersion: row.row_version,
          image: { assetKey: assetInfo.key, url, alt: assetInfo.alt, expiresAt: new Date(now().getTime() + 60000).toISOString() } }) };
      });
    },
    async alternative(input: { userId: string; attemptId: string; idempotencyKey: string; activityKey: string; expectedVersion: number }): Promise<GuidedV2AttemptResult<V2AttemptManifest>> {
      return database.transaction().execute(async transaction => {
        if (!(await v2LockActor(transaction, input.userId))) return { status: "forbidden" };
        return v2Receipt<V2AttemptManifest>(transaction, input.userId, input.idempotencyKey,
          { method: "POST", route: `/v2/guided-learning/attempts/${input.attemptId}/alternative`, body: { activityKey: input.activityKey, expectedVersion: input.expectedVersion } }, async () => {
            const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true, undefined, readDefinition);
            if (authorized.status !== "success") return { status: authorized.status };
            const { row, snapshot, resume } = authorized;
            if (row.status !== "in_progress" || resume.accessiblePractice || snapshot.orderedKeys[resume.activeIndex] !== input.activityKey) return { status: "conflict" };
            if (row.row_version !== input.expectedVersion) return { status: "version_conflict" };
            const variant = accessibleVariant(snapshot, input.activityKey);
            if (!variant) return { status: "conflict" };
            const prior = await transaction.selectFrom("learning_v2_responses").select("id").where("attempt_id", "=", row.id).where("activity_key", "=", variant.key).executeTakeFirst();
            if (prior) return { status: "conflict" };
            const nextResume: GuidedV2AttemptResume = { ...resume,
              accessiblePractice: { sourceActivityKey: input.activityKey, activityKey: variant.key },
              assistedKeys: [...new Set([...resume.assistedKeys, input.activityKey, variant.key])] };
            const updated = await transaction.updateTable("learning_v2_attempts").set({ resume_json: nextResume as JsonValue, row_version: sql<number>`row_version + 1`, updated_at: now() })
              .where("id", "=", row.id).where("row_version", "=", input.expectedVersion).returningAll().executeTakeFirst();
            if (!updated) return { status: "version_conflict" };
            await transaction.insertInto("learning_events").values({ user_id: input.userId, enrollment_id: row.enrollment_id, attempt_id: null,
              event_type: "help_requested", semantic_key: `v2-alternative:${row.id}:${input.activityKey}`,
              payload_json: { v2AttemptId: row.id, activityKey: input.activityKey, alternativeActivityKey: variant.key, modality: variant.representation, kind: "accessible_practice" },
              policy_version: "guided-v2.0", ...await learningEventTime(transaction, input.userId, now()) }).onConflict(conflict => conflict.columns(["user_id", "semantic_key"]).doNothing()).execute();
            await v2RebuildEvidence(transaction, input.userId, row.enrollment_id, row.path_version_id, now(), { definition: authorized });
            const manifest = await v2AttemptManifestFromRow(transaction, updated, authorized);
            return manifest ? { status: "success", value: manifest } : { status: "conflict" };
          }, value => v2ReplayAvailability(transaction, input.userId, value.attemptId, readDefinition));
      });
    },
    async readEvidence(input: { userId: string; enrollmentId: string }): Promise<GuidedV2AttemptResult<GuidedV2EvidenceState>> {
      return database.transaction().execute(async (transaction) => {
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" };
        const enrollment = await transaction.selectFrom("learning_enrollments").selectAll()
          .where("id", "=", input.enrollmentId).where("user_id", "=", input.userId).forUpdate().executeTakeFirst();
        if (!enrollment) return { status: "not_found" };
        if (enrollment.status !== "active") return { status: "access_revoked" };
        const version = await transaction.selectFrom("learning_path_versions").select("policy_version")
          .where("id", "=", enrollment.path_version_id).executeTakeFirst();
        if (version?.policy_version !== "guided-v2.0") return { status: "conflict" };
        return { status: "success", value: await v2RebuildEvidence(transaction, input.userId, enrollment.id, enrollment.path_version_id, now()) };
      });
    },
    async create(input: { userId: string; idempotencyKey: string; clientAttemptId: string;
      enrollmentId: string; target: GuidedV2AttemptTarget; expectedEnrollmentVersion: number;
    }): Promise<GuidedV2AttemptResult<V2AttemptManifest>> {
      return database.transaction().execute(async (transaction) => {
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" };
        return v2Receipt<V2AttemptManifest>(transaction, input.userId, input.idempotencyKey,
          { method: "POST", route: "/v2/guided-learning/attempts", body: {
            clientAttemptId: input.clientAttemptId, enrollmentId: input.enrollmentId,
            target: input.target, expectedEnrollmentVersion: input.expectedEnrollmentVersion,
          } }, async () => {
            const enrollment = await transaction.selectFrom("learning_enrollments").selectAll()
              .where("id", "=", input.enrollmentId).where("user_id", "=", input.userId)
              .forUpdate().executeTakeFirst();
            if (!enrollment) return { status: "not_found" };
            if (enrollment.status !== "active") return { status: "access_revoked" };
            if (enrollment.row_version !== input.expectedEnrollmentVersion) return { status: "version_conflict" };
            const version = await transaction.selectFrom("learning_path_versions").select(["id", "policy_version", "status"])
              .where("id", "=", enrollment.path_version_id).executeTakeFirst();
            if (!version || version.policy_version !== "guided-v2.0" || version.status !== "published") return { status: "conflict" };
            const definition = { success: true as const, data: await readDefinition(transaction, version.id) };
            if (!definition.data || !(await v2ContentAvailable(transaction, version.id, { pathVersionId: version.id, definition: definition.data }))) return { status: "access_revoked" };
            const existing = await transaction.selectFrom("learning_v2_attempts").selectAll()
              .where("user_id", "=", input.userId).where("client_attempt_id", "=", input.clientAttemptId).executeTakeFirst();
            if (existing) {
              const prior = parseGuidedV2AttemptSnapshot(existing.snapshot_json);
              if (existing.enrollment_id !== enrollment.id || !prior
                || hashLearningSnapshot(prior.target) !== hashLearningSnapshot(input.target)) return { status: "conflict" };
              const manifest = await v2AttemptManifestFromRow(transaction, existing, { pathVersionId: version.id, definition: definition.data });
              return manifest ? { status: "success", value: manifest } : { status: "conflict" };
            }
            const snapshot = options.prepareSnapshot
              ? await options.prepareSnapshot(transaction, { userId: input.userId, enrollmentId: enrollment.id,
                pathVersionId: version.id, target: input.target, definition: definition.data, at: now() })
              : prepareCachedGuidedV2ActivitySnapshot(definition.data, version.id, input.target);
            if (!snapshot) return { status: options.prepareSnapshot ? "conflict" : "not_found" };
            if (input.target.kind === "assessment" && input.target.objectiveKey && !snapshot.placement) return { status: "conflict" };
            const created = await transaction.insertInto("learning_v2_attempts").values({
              user_id: input.userId, enrollment_id: enrollment.id, path_version_id: version.id,
              client_attempt_id: input.clientAttemptId, purpose: input.target.kind,
              snapshot_json: snapshot as JsonValue, resume_json: initialGuidedV2AttemptResume() as JsonValue,
            }).returningAll().executeTakeFirstOrThrow();
            await transaction.insertInto("learning_events").values({
              user_id: input.userId, enrollment_id: enrollment.id, attempt_id: null,
              event_type: "activity_presented", semantic_key: `v2-presented:${created.id}`,
              payload_json: { v2AttemptId: created.id, targetKey: input.target.key }, policy_version: "guided-v2.0",
              ...await learningEventTime(transaction, input.userId, now()),
            }).execute();
            await v2MetricEvent(transaction, { userId: input.userId, enrollmentId: enrollment.id, pathVersionId: version.id,
              kind: "route_started", semanticKey: `v2-route-started:${enrollment.id}:${version.id}`, at: now() });
            if (snapshot.activities.some((item) => item.key === input.target.key && item.phase === "remediate")) {
              await v2MetricEvent(transaction, { userId: input.userId, enrollmentId: enrollment.id, pathVersionId: version.id,
                kind: "remediation_started", semanticKey: `v2-remediation:${created.id}`, at: now() });
            }
            await v2RebuildEvidence(transaction, input.userId, enrollment.id, version.id, now(), { definition: { pathVersionId: version.id, definition: definition.data } });
            const manifest = await v2AttemptManifestFromRow(transaction, created, { pathVersionId: version.id, definition: definition.data });
            return manifest ? { status: "success", value: manifest } : { status: "conflict" };
          }, (value) => v2ReplayAvailability(transaction, input.userId, value.attemptId, readDefinition));
      });
    },

    async read(input: { userId: string; attemptId: string; onDefinition?: (loaded: LoadedDefinition) => void }): Promise<GuidedV2AttemptResult<V2AttemptManifest>> {
      return database.transaction().execute(async (transaction) => {
        const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true, undefined, readDefinition);
        if (authorized.status === "access_revoked") {
          await v2PauseRevoked(transaction, input.userId, input.attemptId);
          return { status: "access_revoked" };
        }
        if (authorized.status !== "success") return { status: authorized.status };
        let row = authorized.row;
        if (row.status === "paused") row = await transaction.updateTable("learning_v2_attempts")
          .set({ status: "in_progress", row_version: sql<number>`row_version + 1`, updated_at: now() })
          .where("id", "=", row.id).returningAll().executeTakeFirstOrThrow();
        const manifest = await v2AttemptManifestFromRow(transaction, row, authorized);
        if (manifest) input.onDefinition?.({ pathVersionId: authorized.pathVersionId, definition: authorized.definition });
        return manifest ? { status: "success", value: manifest } : { status: "conflict" };
      });
    },

    async help(input: { userId: string; attemptId: string; idempotencyKey: string; activityKey: string;
      kind: "hint" | "source" | "reveal"; expectedVersion: number;
    }): Promise<GuidedV2AttemptResult<{ help: { kind: "hint" | "source" | "reveal"; text: string }; attempt: V2AttemptManifest }>> {
      return database.transaction().execute(async (transaction) => {
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" };
        return v2Receipt<{ help: { kind: "hint" | "source" | "reveal"; text: string }; attempt: V2AttemptManifest }>(transaction, input.userId, input.idempotencyKey,
          { method: "POST", route: `/v2/guided-learning/attempts/${input.attemptId}/help`, body: {
            activityKey: input.activityKey, kind: input.kind, expectedVersion: input.expectedVersion,
          } }, async () => {
            const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true, undefined, readDefinition);
            if (authorized.status !== "success") return { status: authorized.status };
            const { row, snapshot, resume } = authorized;
            if (row.status !== "in_progress" || activeGuidedV2ActivityKey(snapshot, resume) !== input.activityKey) return { status: "conflict" };
            if (row.row_version !== input.expectedVersion) return { status: "version_conflict" };
            const activity = snapshot.activities.find((item) => item.key === input.activityKey)!;
            // Keep the existing HTTP reveal boundary inside the transactional service as well.
            if (input.kind === "reveal" && (row.purpose === "assessment"
              || !resume.submittedTextByActivity[activity.key]?.trim())) return { status: "conflict" };
            const version = await transaction.selectFrom("learning_path_versions").select("definition_v2_json")
              .where("id", "=", row.path_version_id).executeTakeFirstOrThrow();
            const definition = RoutePackageSchema.safeParse(version.definition_v2_json);
            if (!definition.success) return { status: "conflict" };
            const text = v2HelpText(activity, input.kind, definition.data);
            if (!text.trim()) return { status: "invalid_answer" };
            const nextResume = { ...resume, assistedKeys: [...new Set([...resume.assistedKeys, activity.key])],
              revealedKeys: input.kind === "reveal" ? [...new Set([...resume.revealedKeys, activity.key])] : resume.revealedKeys };
            const updated = await transaction.updateTable("learning_v2_attempts").set({
              resume_json: nextResume as JsonValue, row_version: sql<number>`row_version + 1`, updated_at: now(),
            }).where("id", "=", row.id).where("row_version", "=", input.expectedVersion)
              .returningAll().executeTakeFirst();
            if (!updated) return { status: "version_conflict" };
            await transaction.insertInto("learning_events").values({
              user_id: input.userId, enrollment_id: row.enrollment_id, attempt_id: null,
              event_type: "help_requested", semantic_key: `v2-help:${row.id}:${activity.key}:${input.kind}`,
              payload_json: { v2AttemptId: row.id, activityKey: activity.key, kind: input.kind }, policy_version: "guided-v2.0",
              ...await learningEventTime(transaction, input.userId, now()),
            }).onConflict((conflict) => conflict.columns(["user_id", "semantic_key"]).doNothing()).execute();
            await v2RebuildEvidence(transaction, input.userId, row.enrollment_id, row.path_version_id, now(), { definition: authorized });
            const manifest = await v2AttemptManifestFromRow(transaction, updated, authorized);
            return manifest ? { status: "success", value: { help: { kind: input.kind, text }, attempt: manifest } } : { status: "conflict" };
          }, (value) => v2ReplayAvailability(transaction, input.userId, value.attempt.attemptId, readDefinition));
      });
    },

    async respond(input: { userId: string; attemptId: string; idempotencyKey: string; activityKey: string;
      answer: unknown; confidence: "sure" | "unsure" | "guessed" | null; expectedVersion: number; definition?: LoadedDefinition;
      readSnapshot?: GuidedV2SnapshotReader; rebuildWithState?: MutationEvidence;
    }): Promise<GuidedV2AttemptResult<GuidedV2ResponseReceipt>> {
      const answer = V2AnswerSchema.safeParse(input.answer);
      if (!answer.success) return { status: "invalid_answer" };
      return database.transaction().execute(async (transaction) => {
        await lockLearningRewards(transaction, input.userId);
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" };
        return v2Receipt<GuidedV2ResponseReceipt>(transaction, input.userId, input.idempotencyKey,
          { method: "POST", route: `/v2/guided-learning/attempts/${input.attemptId}/responses`, body: {
            activityKey: input.activityKey, answer: answer.data, confidence: input.confidence,
            expectedVersion: input.expectedVersion,
          } }, async () => {
            const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true, input.definition, readDefinition);
            if (authorized.status !== "success") return { status: authorized.status };
            const { row, snapshot, resume } = authorized;
            const existing = await transaction.selectFrom("learning_v2_responses").selectAll()
              .where("attempt_id", "=", row.id).where("activity_key", "=", input.activityKey).executeTakeFirst();
            if (existing) {
              if (hashLearningSnapshot(existing.answer_json) !== hashLearningSnapshot(answer.data)) return { status: "conflict" };
              const grading = existing.grading_json as BasicGradingResult;
              const feedback = "feedback" in grading && grading.feedback ? grading.feedback : null;
              const manifest = await v2AttemptManifestFromRow(transaction, row, authorized);
              return manifest ? { status: "success", value: { accepted: true, attempt: manifest,
                feedback: { explanation: feedback?.explanation ?? "", commonError: feedback?.commonError ?? "",
                  ...(feedback?.partialScore01 === undefined ? {} : { partialScore01: feedback.partialScore01 }),
                  score01: existing.score01, sources: manifest.acceptedResponses.find(item => item.activityKey === input.activityKey)?.feedback.sources ?? [] } } } : { status: "conflict" };
            }
            if (row.status !== "in_progress" || activeGuidedV2ActivityKey(snapshot, resume) !== input.activityKey) return { status: "conflict" };
            if (row.row_version !== input.expectedVersion) return { status: "version_conflict" };
            const activity = snapshot.activities.find((item) => item.key === input.activityKey)!;
            const graded = gradeBasicActivity(activity, answer.data, {
              assessment: row.purpose === "assessment",
              revealed: resume.revealedKeys.includes(activity.key),
              submittedText: resume.submittedTextByActivity[activity.key],
              confidence: input.confidence,
            });
            if (graded.status === "invalid") return { status: "invalid_answer" };
            if (graded.status === "awaiting_reveal" || graded.status === "awaiting_self_rating") {
              const nextResume: GuidedV2AttemptResume = {
                ...resume, submittedTextByActivity: { ...resume.submittedTextByActivity,
                  [activity.key]: graded.submittedText },
              };
              const updated = await transaction.updateTable("learning_v2_attempts").set({
                resume_json: nextResume as JsonValue, row_version: sql<number>`row_version + 1`, updated_at: now(),
              }).where("id", "=", row.id).where("row_version", "=", input.expectedVersion)
                .returningAll().executeTakeFirst();
              if (!updated) return { status: "version_conflict" };
              const manifest = await v2AttemptManifestFromRow(transaction, updated, authorized);
              return manifest ? { status: "success", value: { accepted: false, attempt: manifest,
                feedback: { explanation: "", commonError: "", score01: null, sources: [] } } } : { status: "conflict" };
            }
            const serverTime = now();
            const response = await transaction.insertInto("learning_v2_responses").values({
              attempt_id: row.id, user_id: input.userId, enrollment_id: row.enrollment_id,
              path_version_id: row.path_version_id, activity_key: activity.key,
              objective_key: activity.objectiveKey, equivalence_key: activity.equivalenceKey,
              item_revision_hash: guidedV2ItemRevisionHash(activity), modality: activity.representation,
              purpose: snapshot.placement ? "diagnostic" : row.purpose === "review" ? "review" : activity.use,
              answer_json: answer.data as JsonValue, grading_json: graded as JsonValue,
              grading_source: graded.gradingSource, confidence: input.confidence,
              assisted: Boolean(resume.accessiblePractice) || resume.assistedKeys.includes(activity.key), novel_at_presentation: Boolean(
                row.snapshot_json && typeof row.snapshot_json === "object" && !Array.isArray(row.snapshot_json)
                && Array.isArray(row.snapshot_json.novelKeys) && row.snapshot_json.novelKeys.includes(activity.key)),
              score01: graded.score01, accepted_at: serverTime,
            }).returning("id").executeTakeFirstOrThrow();
            const nextResume: GuidedV2AttemptResume = { ...resume, activeIndex: resume.activeIndex + (resume.accessiblePractice ? 0 : 1), accessiblePractice: null };
            const updated = await transaction.updateTable("learning_v2_attempts").set({
              resume_json: nextResume as JsonValue, row_version: sql<number>`row_version + 1`, updated_at: serverTime,
            }).where("id", "=", row.id).where("row_version", "=", input.expectedVersion)
              .returningAll().executeTakeFirst();
            if (!updated) return { status: "version_conflict" };
            if (!resume.accessiblePractice && !snapshot.placement) await transaction.insertInto("learning_v2_activity_state").values({
              enrollment_id: row.enrollment_id, user_id: input.userId, path_version_id: row.path_version_id,
              activity_key: activity.key, state: "completed", evidence_attempt_id: row.id,
            }).onConflict((conflict) => conflict.columns(["enrollment_id", "path_version_id", "activity_key"])
              .doUpdateSet({ state: "completed", evidence_attempt_id: row.id,
                row_version: sql<number>`learning_v2_activity_state.row_version + 1`, updated_at: serverTime })).execute();
            const completedCase = snapshot.activities.find((item) => item.kind === "case"
              && item.payload.stages.at(-1)?.childActivityKey === activity.key);
            if (completedCase) {
              await transaction.insertInto("learning_v2_activity_state").values({
                enrollment_id: row.enrollment_id, user_id: input.userId, path_version_id: row.path_version_id,
                activity_key: completedCase.key, state: "completed", evidence_attempt_id: row.id,
              }).onConflict((conflict) => conflict.columns(["enrollment_id", "path_version_id", "activity_key"])
                .doUpdateSet({ state: "completed", evidence_attempt_id: row.id,
                  row_version: sql<number>`learning_v2_activity_state.row_version + 1`, updated_at: serverTime })).execute();
            }
            const acceptedEvent = await transaction.insertInto("learning_events").values({
              user_id: input.userId, enrollment_id: row.enrollment_id, attempt_id: null,
              event_type: "response_accepted", semantic_key: `v2-response:${row.id}:${activity.key}`,
              payload_json: { v2AttemptId: row.id, responseId: response.id, activityKey: activity.key },
              policy_version: "guided-v2.0", ...await learningEventTime(transaction, input.userId, serverTime),
            }).returning("id").executeTakeFirstOrThrow();
            if (row.purpose !== "assessment" && graded.gradingSource === "server" && graded.score01 === 1
              && !resume.accessiblePractice && !resume.assistedKeys.includes(activity.key)) await awardPracticeV2(transaction, {
                userId: input.userId, pathVersionId: row.path_version_id, objectiveKey: activity.objectiveKey,
                equivalenceKey: activity.equivalenceKey, responseId: response.id, eventId: acceptedEvent.id, acceptedAt: serverTime,
              });
            if (input.rebuildWithState) await input.rebuildWithState(transaction, row.enrollment_id, authorized, serverTime);
            else await v2RebuildEvidence(transaction, input.userId, row.enrollment_id, row.path_version_id, serverTime,
              { definition: authorized, readSnapshot: input.readSnapshot });
            const manifest = await v2AttemptManifestFromRow(transaction, updated, authorized);
            const feedback = graded.feedback;
            return manifest ? { status: "success", value: { accepted: true, attempt: manifest,
              feedback: { explanation: feedback.explanation, commonError: feedback.commonError,
                ...(feedback.partialScore01 === undefined ? {} : { partialScore01: feedback.partialScore01 }),
                score01: graded.score01, sources: manifest.acceptedResponses.find(item => item.activityKey === input.activityKey)?.feedback.sources ?? [] } } } : { status: "conflict" };
          }, (value) => v2ReplayAvailability(transaction, input.userId, value.attempt.attemptId, readDefinition));
      });
    },

    async complete(input: { userId: string; attemptId: string; idempotencyKey: string; expectedVersion: number; definition?: LoadedDefinition;
      readSnapshot?: GuidedV2SnapshotReader; rebuildWithState?: MutationEvidence;
    }): Promise<GuidedV2AttemptResult<V2AttemptManifest>> {
      return database.transaction().execute(async (transaction) => {
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" };
        return v2Receipt<V2AttemptManifest>(transaction, input.userId, input.idempotencyKey,
          { method: "POST", route: `/v2/guided-learning/attempts/${input.attemptId}/complete`,
            body: { expectedVersion: input.expectedVersion } }, async () => {
            const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true, input.definition, readDefinition);
            if (authorized.status !== "success") return { status: authorized.status };
            const { row, snapshot, resume } = authorized;
            if (row.status !== "in_progress" || resume.activeIndex !== snapshot.orderedKeys.length) return { status: "conflict" };
            if (row.row_version !== input.expectedVersion) return { status: "version_conflict" };
            const count = await transaction.selectFrom("learning_v2_responses")
              .select(sql<number>`count(*)::int`.as("count")).where("attempt_id", "=", row.id)
              .where("activity_key", "in", snapshot.orderedKeys)
              .executeTakeFirstOrThrow();
            if (count.count !== snapshot.orderedKeys.length) return { status: "conflict" };
            const serverTime = now();
            const updated = await transaction.updateTable("learning_v2_attempts").set({
              status: "completed", submitted_at: serverTime, updated_at: serverTime,
              row_version: sql<number>`row_version + 1`, outcome_json: { responsesCount: count.count },
            }).where("id", "=", row.id).where("row_version", "=", input.expectedVersion)
              .returningAll().executeTakeFirst();
            if (!updated) return { status: "version_conflict" };
            await transaction.insertInto("learning_events").values({
              user_id: input.userId, enrollment_id: row.enrollment_id, attempt_id: null,
              event_type: row.purpose === "assessment" ? "assessment_submitted"
                : row.purpose === "review" ? "review_completed" : "activity_completed",
              semantic_key: `v2-complete:${row.id}`,
              payload_json: { v2AttemptId: row.id, responsesCount: count.count },
              policy_version: "guided-v2.0", ...await learningEventTime(transaction, input.userId, serverTime),
            }).execute();
            if (snapshot.target.kind === "assessment") {
              const kind = authorized.definition.assessments.find((item) => item.key === snapshot.target.key)?.kind;
              if (kind) await v2MetricEvent(transaction, { userId: input.userId, enrollmentId: row.enrollment_id,
                pathVersionId: row.path_version_id, kind: kind.startsWith("retention") ? "retention_submitted" : `${kind}_submitted`,
                semanticKey: `v2-assessment-submitted:${row.id}`, at: serverTime });
            }
            const state = input.rebuildWithState
              ? await input.rebuildWithState(transaction, row.enrollment_id, authorized, serverTime)
              : await v2RebuildEvidence(transaction, input.userId, row.enrollment_id, row.path_version_id, serverTime,
                { definition: authorized, readSnapshot: input.readSnapshot });
            if (snapshot.target.kind === "assessment") {
              const gate = authorized.definition.assessments.find((item) => item.key === snapshot.target.key && item.kind === "unit_gate");
              if (gate && state.gates.some((item) => item.unitKey === gate.afterUnitKey && item.passed)) {
                await v2MetricEvent(transaction, { userId: input.userId, enrollmentId: row.enrollment_id,
                  pathVersionId: row.path_version_id, kind: "gate_passed", semanticKey: `v2-gate:${row.id}`, at: serverTime });
              }
            }
            const manifest = await v2AttemptManifestFromRow(transaction, updated, authorized);
            return manifest ? { status: "success", value: manifest } : { status: "conflict" };
          }, (value) => v2ReplayAvailability(transaction, input.userId, value.attemptId, readDefinition));
      });
    },
  };
}

/** Aggregate adapter. Its HTTP caller enforces coordinator/administrator roles. */
export function createPostgresGuidedV2MetricsService(database: DatabaseClient, options: { now?: () => Date } = {}) {
  const now = () => options.now?.() ?? new Date();
  return {
    async feedbackViewed(input: { userId: string; attemptId: string; activityKey: string }) {
      return database.transaction().execute(async (transaction) => {
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" as const };
        const authorized = await v2AuthorizedAttempt(transaction, input.userId, input.attemptId, true);
        if (authorized.status !== "success") return authorized;
        const response = await transaction.selectFrom("learning_v2_responses").select("id")
          .where("attempt_id", "=", input.attemptId).where("activity_key", "=", input.activityKey).executeTakeFirst();
        if (!response || (authorized.row.purpose === "assessment" && authorized.row.status !== "completed")) return { status: "conflict" as const };
        await v2MetricEvent(transaction, { userId: input.userId, enrollmentId: authorized.row.enrollment_id,
          pathVersionId: authorized.row.path_version_id, kind: "feedback_viewed", semanticKey: `v2-feedback:${response.id}`, at: now() });
        return { status: "success" as const };
      });
    },
    async heartbeat(input: { userId: string; enrollmentId: string; deviceKey: string; tickKey: string; visible: boolean }) {
      const parsed = V2HeartbeatSchema.safeParse({ deviceKey: input.deviceKey, tickKey: input.tickKey, visible: input.visible });
      if (!parsed.success) return { status: "invalid" as const };
      return database.transaction().execute(async (transaction) => {
        const actor = await v2LockActor(transaction, input.userId);
        if (!actor) return { status: "forbidden" as const };
        const enrollment = await transaction.selectFrom("learning_enrollments").selectAll()
          .where("id", "=", input.enrollmentId).where("user_id", "=", input.userId).forUpdate().executeTakeFirst();
        if (!enrollment) return { status: "not_found" as const };
        const version = await transaction.selectFrom("learning_path_versions").select("policy_version").where("id", "=", enrollment.path_version_id).executeTakeFirst();
        if (enrollment.status !== "active" || version?.policy_version !== "guided-v2.0"
          || !(await v2ContentAvailable(transaction, enrollment.path_version_id))) return { status: "access_revoked" as const };
        const at = now(), semanticKey = `v2-heartbeat:${enrollment.path_version_id}:${enrollment.id}:${input.deviceKey}:${input.tickKey}`;
        const existing = await transaction.selectFrom("learning_events").select("payload_json")
          .where("user_id", "=", input.userId).where("semantic_key", "=", semanticKey).executeTakeFirst();
        if (existing) return { status: "success" as const };
        const interaction = await transaction.selectFrom("learning_events").select("occurred_at")
          .where("user_id", "=", input.userId).where("enrollment_id", "=", enrollment.id)
          .where("policy_version", "=", "guided-v2.0").where("event_type", "in", ["activity_presented", "response_accepted", "help_requested"])
          .where("occurred_at", "<=", at).orderBy("occurred_at", "desc").executeTakeFirst();
        const interval = heartbeatIntervalV2(at, interaction?.occurred_at ?? null, input.visible);
        // Persist empty ticks too: replay after becoming visible cannot rewrite the original tick.
        await v2MetricEvent(transaction, { userId: input.userId, enrollmentId: enrollment.id,
          pathVersionId: enrollment.path_version_id, kind: "heartbeat", semanticKey, at, interval: interval ?? undefined });
        return { status: "success" as const };
      });
    },
    async metrics(input: { pathId: string; pathVersionId: string; cohortStart: string; cohortEnd: string }) {
      return database.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(async (transaction) => {
        const at = now();
        const version = await transaction.selectFrom("learning_path_versions").select("definition_v2_json")
          .where("id", "=", input.pathVersionId).where("path_id", "=", input.pathId).where("policy_version", "=", "guided-v2.0").executeTakeFirst();
        if (!version) return { status: "not_found" as const };
        const definition = RoutePackageSchema.parse(version.definition_v2_json);
        const enrollments = await transaction.selectFrom("learning_enrollments").select(["id", "user_id", "created_at"])
          .where("path_id", "=", input.pathId).where("path_version_id", "=", input.pathVersionId)
          .where("created_at", ">=", new Date(input.cohortStart)).where("created_at", "<", new Date(input.cohortEnd))
          .where("created_at", "<=", at).orderBy("user_id").execute();
        const learners: MetricLearnerV2[] = [], assessments: MetricAssessmentV2[] = [], heartbeats: MetricHeartbeatV2[] = [];
        for (const enrollment of enrollments) {
          const facts = await readGuidedV2SourceFacts(transaction, enrollment.user_id, enrollment.id, input.pathVersionId);
          const { achievements: state, snapshots } = replayEvidence(definition, input.pathVersionId, facts);
          learners.push({ enrollmentId: enrollment.id, activatedAt: enrollment.created_at.toISOString(),
            requiredObjectiveKeys: definition.objectives.filter((item) => item.required).map((item) => item.key),
            firstMasteredAt: Object.fromEntries(state.objectives.filter((item) => item.firstMasteredAt).map((item) => [item.objectiveKey, item.firstMasteredAt!])),
            completedAt: state.route.completedAt, masteredAt: state.route.masteredAt, consolidatedAt: state.route.consolidatedAt });
          const attempts = facts.attempts.filter(item => item.path_version_id === input.pathVersionId);
          const currentAttempts = new Set(attempts.map(item => item.id));
          const responses = facts.responses.filter(item => item.path_version_id === input.pathVersionId);
          const events = facts.events.filter(item => item.occurred_at <= at);
          for (const event of events) {
            const payload = event.payload_json;
            if (event.event_type === "heartbeat" && payload && typeof payload === "object" && !Array.isArray(payload)
              && payload.pathVersionId === input.pathVersionId && typeof payload.start === "string" && typeof payload.end === "string") {
              heartbeats.push({ enrollmentId: enrollment.id, semanticKey: event.semantic_key, start: payload.start, end: payload.end });
            }
          }
          for (const attempt of attempts) {
            if (attempt.status !== "completed" || !attempt.submitted_at || attempt.submitted_at > at) continue;
            const snapshot = snapshots.get(attempt.id);
            if (!snapshot || snapshot.target.kind !== "assessment") continue;
            const assessment = definition.assessments.find((item) => item.key === snapshot.target.key);
            if (!assessment || !["diagnostic", "final", "retention7", "retention30"].includes(assessment.kind)) continue;
            const presented = events.find((event) => event.semantic_key === `v2-presented:${attempt.id}`)?.occurred_at ?? attempt.started_at;
            const prior = responses.filter((response) => response.accepted_at < presented);
            const priorPresentations: RouteActivity[] = [];
            for (const event of events.filter((item) => item.occurred_at < presented
              && ["activity_presented", "help_requested"].includes(item.event_type))) {
              const payload = event.payload_json;
              if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.v2AttemptId !== "string") continue;
              if (!currentAttempts.has(payload.v2AttemptId)) continue;
              const previousSnapshot = snapshots.get(payload.v2AttemptId);
              const key = typeof payload.activityKey === "string" ? payload.activityKey : previousSnapshot?.orderedKeys[0];
              const activity = previousSnapshot?.activities.find((item) => item.key === key);
              if (activity) priorPresentations.push(activity);
            }
            assessments.push({ enrollmentId: enrollment.id, attemptId: attempt.id, kind: assessment.kind as MetricAssessmentV2["kind"],
              acceptedAt: attempt.submitted_at.toISOString(), objectiveKeys: [...new Set(snapshot.orderedKeys.map((key) => snapshot.activities.find((item) => item.key === key)!.objectiveKey))],
              answers: responses.filter((response) => response.attempt_id === attempt.id).map((response) => {
                const modalities = [...prior.filter((item) => item.objective_key === response.objective_key).map((item) => item.modality),
                  ...priorPresentations.filter((item) => item.objectiveKey === response.objective_key).map((item) => item.representation)];
                return { objectiveKey: response.objective_key, equivalenceKey: response.equivalence_key,
                  modality: response.modality, score01: response.score01, gradingSource: response.grading_source, assisted: response.assisted,
                  novelAtPresentation: response.novel_at_presentation && !prior.some((item) => item.equivalence_key === response.equivalence_key)
                    && !priorPresentations.some((item) => item.equivalenceKey === response.equivalence_key),
                  newModality: modalities.length > 0 && !modalities.includes(response.modality) };
              }) });
          }
        }
        return { status: "success" as const, value: calculateMetricsV2({ ...input, nowUtc: at.toISOString(), learners, assessments, heartbeats }) };
      });
    },
  };
}

