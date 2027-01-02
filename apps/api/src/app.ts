import { registerBilling } from "./vexpay-subscriptions.js";
import { registerVex } from "./vexpay.js";
import { createHmac, randomUUID } from "node:crypto";
import { imageReferences } from "./guide-image-inventory.js";
import { guideImages, publishedImage } from "./guide-images.js";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { z } from "zod";
import {
  AdminRoleLookupQuerySchema,
  AdminRoleMutationRequestSchema,
  AdminRoleResponseSchema,
  ContentAssetSchema,
  ContentAssetUploadRequestSchema,
  ContentAssetUploadResponseSchema,
  ContentCatalogResponseSchema,
  ContentDraftSchema,
  ContentItemSchema,
  ContentKindSchema,
  ContentTransitionRequestSchema,
  ContentWorkspaceResponseSchema,
  DeletedSubjectSchema,
  ContentSubjectAssignmentRequestSchema,
  SubjectCatalogResponseSchema,
  SubjectCreateRequestSchema,
  SubjectDetailResponseSchema,
  SubjectResponseSchema,
  CurrentUserResponseSchema,
  type ContentMutationFailure,
  type IdentityRequest,
  type SubjectMutationFailure,
  type SubjectProvider,
  type ContentProvider,
  type GuidedLearningProvider,
  type IdentityProvider,
  type RoleManagementProvider,
  HealthResponseSchema,
  LessonProgressRouteParamsSchema,
  LessonProgressResponseSchema,
  type LearningProvider,
  UpdateLessonProgressRequestSchema,
  type ProviderUser,
} from "@cediah/contracts";
import { type ApiEnvironment, readEnvironment } from "./config.js";
import { type AuthService, createBetterAuthService } from "./auth.js";
import { getContentCapabilities } from "./content-authorization.js";
import { registerQuestionBank } from "./question-bank.js";
import { registerFlashcards } from "./flashcards.js";
import { registerContentTopicEditorRoutes } from "./content-topic-editor-routes.js";
import { createPostgresDatabase, createPostgresPool } from "./db/database.js";
import { applySqlMigrations } from "./db/migrate.js";
import { createPostgresLearningProvider } from "./providers/postgres-learning.js";
import {
  createPostgresContentProvider,
  type PostgresContentProvider,
} from "./providers/postgres-content.js";
import { createPostgresRoleManagementProvider } from "./providers/postgres-role-management.js";
import { createPostgresSubjectProvider } from "./providers/postgres-subjects.js";
import { createPostgresGuidedLearningProvider } from "./providers/postgres-guided-learning.js";
import { createS3ObjectStorage } from "./providers/s3-object-storage.js";
import { registerGuidedLearningEditorRoutes } from "./guided-learning/editor-routes.js";
import { registerGuidedLearningRoutes } from "./guided-learning/routes.js";
import { registerLearningResourceRoutes } from "./guided-learning/resource-reader.js";
import { registerGuidedV2Routes, createGuidedV2HttpProvider, type GuidedV2HttpProvider } from "./guided-learning/v2/routes.js";
import { registerGuidedV2MetricsRoutes } from "./guided-learning/v2/metrics.js";
import { registerGuidedV2EditorImportRoutes, type GuidedV2EditorProvider } from "./guided-learning/v2/editor-routes.js";
import { canReadRouteFigure, createPostgresGuidedLearningV2Provider, createPostgresGuidedV2MetricsService } from "./providers/postgres-guided-learning-v2.js";
import {
  registerGuidedLearningObservability,
  type GuidedLearningObserver,
} from "./guided-learning/observability.js";

type AppDependencies = {
  authService?: AuthService;
  contentProvider?: ContentProvider;
  guidedLearningProvider?: GuidedLearningProvider;
  guidedLearningV2Provider?: GuidedV2HttpProvider;
  guidedLearningV2EditorProvider?: GuidedV2EditorProvider;
  guidedLearningObserver?: GuidedLearningObserver;
  subjectProvider?: SubjectProvider;
  roleManagementProvider?: RoleManagementProvider;
  identityProvider?: IdentityProvider;
  learningProvider?: LearningProvider;
};

type UserResolution =
  | { kind: "authenticated"; user: ProviderUser }
  | { kind: "identity_unavailable" }
  | { kind: "unauthorized" };

type EditorResolution =
  | {
      capabilities: ReturnType<typeof getContentCapabilities>;
      kind: "authenticated";
      roles: Awaited<ReturnType<ContentProvider["getRoles"]>>;
      user: ProviderUser;
    }
  | { kind: "content_unavailable" }
  | Exclude<UserResolution, { kind: "authenticated" }>;

type AdministratorResolution =
  | {
      kind: "authenticated";
      roles: Awaited<ReturnType<RoleManagementProvider["getRoles"]>>;
      user: ProviderUser;
    }
  | { kind: "forbidden" }
  | { kind: "role_unavailable" }
  | Exclude<UserResolution, { kind: "authenticated" }>;

const ContentIdParamsSchema = z.object({ contentId: z.string().uuid() });
const DeletedContentSchema = z.object({ id: z.string().uuid() });
const ContentAssetIdParamsSchema = z.object({ assetId: z.string().uuid() });
const ContentSlugParamsSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
const SubjectSlugParamsSchema = ContentSlugParamsSchema;
const SubjectIdParamsSchema = z.object({ subjectId: z.string().uuid() });
const ContentTopicCreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  subjectIds: z.array(z.string().uuid()).min(1).max(20),
});
const ContentTopicResponseSchema = z.object({
  topic: z.object({
    name: z.string().trim().min(1).max(120),
    subjectIds: z.array(z.string().uuid()),
  }),
});
const ContentListQuerySchema = z.object({
  kind: ContentKindSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  subjectId: z.string().uuid().optional(),
  sort: z.enum(["recent", "views"]).optional(),
});


function toIdentityRequest(headers: FastifyRequest["headers"]): IdentityRequest {
  const forwardedFor = headers["x-forwarded-for"];
  return {
    authorization: headers.authorization,
    cookie: headers.cookie,
    forwardedFor: Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor,
    userAgent: headers["user-agent"],
  };
}

async function resolveRequestUser(
  request: IdentityRequest,
  identityProvider: IdentityProvider | undefined,
): Promise<UserResolution> {
  if (!request.authorization && !request.cookie) return { kind: "unauthorized" };
  if (!identityProvider) return { kind: "identity_unavailable" };

  try {
    const user = await identityProvider.getUser(request);
    return user ? { kind: "authenticated", user } : { kind: "unauthorized" };
  } catch {
    return { kind: "identity_unavailable" };
  }
}

async function resolveEditorUser(
  request: IdentityRequest,
  identityProvider: IdentityProvider | undefined,
  contentProvider: ContentProvider | undefined,
): Promise<EditorResolution> {
  const resolution = await resolveRequestUser(request, identityProvider);
  if (resolution.kind !== "authenticated") return resolution;
  if (!contentProvider) return { kind: "content_unavailable" };

  try {
    const roles = await contentProvider.getRoles(resolution.user.id);
    return {
      capabilities: getContentCapabilities(roles),
      kind: "authenticated",
      roles,
      user: resolution.user,
    };
  } catch {
    return { kind: "content_unavailable" };
  }
}

async function resolveAdministratorUser(
  request: IdentityRequest,
  identityProvider: IdentityProvider | undefined,
  roleManagementProvider: RoleManagementProvider | undefined,
): Promise<AdministratorResolution> {
  const resolution = await resolveRequestUser(request, identityProvider);
  if (resolution.kind !== "authenticated") return resolution;
  if (!roleManagementProvider) return { kind: "role_unavailable" };

  try {
    const roles = await roleManagementProvider.getRoles(resolution.user.id);
    if (!roles.includes("administrator")) return { kind: "forbidden" };
    return { kind: "authenticated", roles, user: resolution.user };
  } catch {
    return { kind: "role_unavailable" };
  }
}

function sendUserResolutionError(
  resolution: Exclude<UserResolution, { kind: "authenticated" }>,
  reply: FastifyReply,
) {
  if (resolution.kind === "unauthorized") {
    return reply.status(401).header("Cache-Control", "no-store").send({ error: "unauthorized" });
  }

  return reply.status(503).header("Cache-Control", "no-store").send({ error: "identity_unavailable" });
}

function sendEditorResolutionError(
  resolution: Exclude<EditorResolution, { kind: "authenticated" }>,
  reply: FastifyReply,
) {
  if (resolution.kind === "content_unavailable") {
    return reply
      .status(503)
      .header("Cache-Control", "no-store")
      .send({ error: "content_unavailable" });
  }

  return sendUserResolutionError(resolution, reply);
}

function sendAdministratorResolutionError(
  resolution: Exclude<AdministratorResolution, { kind: "authenticated" }>,
  reply: FastifyReply,
) {
  if (resolution.kind === "forbidden") {
    return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
  }
  if (resolution.kind === "role_unavailable") {
    return reply
      .status(503)
      .header("Cache-Control", "no-store")
      .send({ error: "role_management_unavailable" });
  }
  return sendUserResolutionError(resolution, reply);
}

function sendRoleManagementError(
  error: "forbidden" | "last_administrator" | "not_found" | "conflict",
  reply: FastifyReply,
) {
  if (error === "forbidden") {
    return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
  }
  if (error === "not_found") {
    return reply.status(404).header("Cache-Control", "no-store").send({ error: "user_not_found" });
  }
  if (error === "last_administrator") {
    return reply.status(409).header("Cache-Control", "no-store").send({ error: "last_administrator" });
  }
  return reply.status(409).header("Cache-Control", "no-store").send({ error: "role_conflict" });
}

function sendContentMutationError(error: ContentMutationFailure, reply: FastifyReply) {
  if (error === "not_found") {
    return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
  }
  if (error === "forbidden") {
    return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
  }

  return reply
    .status(409)
    .header("Cache-Control", "no-store")
    .send({ error: error === "not_publishable" ? "content_not_publishable" : "content_conflict" });
}

function sendSubjectMutationError(error: SubjectMutationFailure, reply: FastifyReply) {
  if (error === "not_found") {
    return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
  }
  if (error === "forbidden") {
    return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
  }
  return reply.status(409).header("Cache-Control", "no-store").send({ error: "subject_conflict" });
}

export async function buildApp(
  environment: ApiEnvironment = readEnvironment(),
  dependencies: AppDependencies = {},
): Promise<FastifyInstance> {
  const pool = environment.databaseUrl
    ? createPostgresPool({ connectionString: environment.databaseUrl })
    : undefined;
  if (pool && environment.migrationsEnabled !== false && environment.migrationsPath) {
    try {
      await applySqlMigrations(pool, environment.migrationsPath, { legacyContentMode: environment.legacyContentMode });
    } catch (error) {
      await pool.end();
      throw error;
    }
  }
  const database = pool ? createPostgresDatabase(pool) : undefined;
  const contentAssetStorage = environment.contentStorage
    ? createS3ObjectStorage(environment.contentStorage)
    : undefined;
  const createdAuthService =
    environment.auth && pool
      ? createBetterAuthService(environment.auth,
          environment.auth.databaseUrl === environment.databaseUrl ? { pool } : undefined)
      : undefined;
  const authService = dependencies.authService ?? createdAuthService;
  const contentProvider =
    dependencies.contentProvider ??
    (database
      ? createPostgresContentProvider(database, { assetStorage: contentAssetStorage, imageRoot: process.env.GUIDE_IMAGE_DIR,
          onImageError: error => app.log.error({ err: error }, "Guide image removal failed") })
      : undefined);
  const subjectProvider =
    dependencies.subjectProvider ??
    (database ? createPostgresSubjectProvider(database) : undefined);
  const roleManagementProvider =
    dependencies.roleManagementProvider ??
    (database ? createPostgresRoleManagementProvider(database) : undefined);
  const identityProvider =
    dependencies.identityProvider ??
    authService;
  const learningProvider =
    dependencies.learningProvider ??
    (database ? createPostgresLearningProvider(database) : undefined);
  const guidedLearningProvider = environment.guidedLearningEnabled
    ? dependencies.guidedLearningProvider ??
      (database ? createPostgresGuidedLearningProvider(database) : undefined)
    : undefined;
  const app = Fastify({
    bodyLimit: 1_048_576,
    logger:
      environment.NODE_ENV === "test"
        ? false
        : {
            level: environment.NODE_ENV === "production" ? "info" : "debug",
            serializers: { req: (request) => ({ method: request.method,
              url: request.url?.split("?")[0]?.replace(/(\/api\/auth\/reset-password\/).*/, "$1[redacted]") }) },
            redact: [
              "req.headers.authorization",
              "req.headers.cookie",
              "req.headers.x-auth-proxy-secret",
              "res.headers.set-cookie",
            ],
          },
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    trustProxy: false,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  });

  await app.register(cors, {
    credentials: true,
    methods: ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST"],
    origin(origin, callback) {
      if (!origin || environment.webOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed"), false);
    },
  });

  if (pool) {
    await registerVex(app, pool, async (request, admin) => {
      const identity = toIdentityRequest(request.headers);
      const result = admin
        ? await resolveAdministratorUser(identity, identityProvider, roleManagementProvider)
        : await resolveRequestUser(identity, identityProvider);
      return result.kind === "authenticated" ? result.user.id : null;
    });
  }

  await app.register(guideImages, {
    database,
    root: process.env.GUIDE_IMAGE_DIR,
    references: pool ? () => imageReferences(pool) : undefined,
    async editor(request) {
      const actor = await resolveEditorUser(toIdentityRequest(request.headers), identityProvider, contentProvider);
      return actor.kind === "authenticated" && actor.capabilities.canUpload
        ? { id: actor.user.id, all: actor.capabilities.canEditAll }
        : null;
    },
    published: (src) => pool ? publishedImage(pool, src, paymentRequired) : Promise.resolve(false),
    subscriberImage: async (src, request) => {
      if (!pool) return false;
      const owner = await studyOwner(request);
      if (typeof owner !== "string") return false;
      const paid = await canReadPaid(request);
      const attempt = new URL(request.url, "http://localhost").searchParams.get("attempt");
      if (attempt && database && environment.guidedLearningEnabled && environment.guidedLearningV2Enabled
        && (!environment.guidedLearningV2Allowlist?.size || environment.guidedLearningV2Allowlist.has(owner))
        && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(attempt)
        && await canReadRouteFigure(database, owner, attempt, src)) {
        if (!paymentRequired || paid) return true;
        const restricted = await pool.query(`select 1 from learning_v2_attempts a
          join learning_v2_bindings b on b.path_version_id=a.path_version_id
          join content_items c on c.id=b.source_content_id
          where a.id=$1 and c.requires_subscription limit 1`, [attempt]);
        return !restricted.rowCount;
      }
      if (paymentRequired && paid && await publishedImage(pool, src)) return true;
      const match = await pool.query(`select 1 from bank_items where not archived and not source_hidden
        and (not source_paid or $2) and (image=$1 or (question->'moreImages') ? $1 or
          ((question->'explanationImages') ? $1 and exists (
            select from bank_sessions s where s.user_id=$3 and s.mode='study' and s.checked ? bank_items.revision)))
        union all select 1 from bank_revisions r where exists(
          select from question_bank_exams e where user_id=$3 and question_keys @> array[r.key]
            and (r.image=$1 or (r.question->'moreImages') ? $1 or
              (e.mode='study' and e.outcomes ? r.key and (r.question->'explanationImages') ? $1))) limit 1`, [src,paid,owner]);
      return !!match.rowCount;
    },
  });

  await registerContentTopicEditorRoutes(app, {
    contentProvider,
    database,
    identityProvider,
  });

  if (authService) {
    app.route({
      method: ["GET", "POST"],
      url: "/api/auth/*",
      bodyLimit: 16_384,
      async handler(request, reply) {
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) {
          if (Array.isArray(value)) {
            value.forEach((item) => headers.append(name, item));
          } else if (value !== undefined) {
            headers.set(name, String(value));
          }
        }

        const method = request.method.toUpperCase();
        const body =
          method === "GET" || method === "HEAD" || request.body === undefined
            ? undefined
            : typeof request.body === "string"
              ? request.body
              : JSON.stringify(request.body);
        const authRequest = new Request(
          new URL(request.url, `http://${request.headers.host ?? "localhost"}`),
          { body, headers, method },
        );
        const response = await authService.handle(authRequest);

        reply.status(response.status);
        response.headers.forEach((value, name) => {
          if (name.toLowerCase() !== "set-cookie") reply.header(name, value);
        });
        const responseHeaders = response.headers as Headers & {
          getSetCookie?: () => string[];
        };
        const setCookies = responseHeaders.getSetCookie?.() ?? [];
        if (setCookies.length > 0) reply.header("set-cookie", setCookies);
        return reply.send(response.body ? await response.text() : null);
      },
    });
  }

  app.addHook("onClose", async () => {
    await createdAuthService?.close();
    await database?.destroy();
  });

  // Share concurrent probes and bound the rate independently of the liveness check.
  let readiness: Promise<boolean> | undefined;
  const paymentRequired = process.env.VEXPAY_ENFORCE_ACCESS === "true";
  async function canReadPaid(request: FastifyRequest) {
    if (!paymentRequired) return true;
    const viewer = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    if (viewer.kind !== "authenticated") return false;
    const { user } = viewer;
    if (contentProvider && getContentCapabilities(await contentProvider.getRoles(user.id)).canCreate) return true;
    const mode = process.env.VEXPAY_MODE;
    if (!pool || (mode !== "live" && mode !== "test")) return false;
    if (mode === "test" && !process.env.VEXPAY_TEST_EMAILS?.toLowerCase().split(",").some(e => e.trim() === user.email.toLowerCase())) return false;
    const paid = await pool.query(`select 1 from vexpay_subscriptions
      where user_id=$1 and live=$2 and not canceled and paid_until > now()`, [user.id, mode === "live"]);
    return !!paid.rowCount;
  }
  async function visible<T extends { requiresSubscription?: boolean }>(items: T[], request: FastifyRequest) {
    if (!items.some(item => item.requiresSubscription) || await canReadPaid(request)) return items;
    return items.filter(item => !item.requiresSubscription);
  }
  async function studyOwner(request: FastifyRequest): Promise<string | 401 | 503> {
    const result = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    return result.kind === "authenticated" ? result.user.id : result.kind === "unauthorized" ? 401 : 503;
  }
  registerFlashcards(app, pool, studyOwner, canReadPaid);
  registerQuestionBank(app, pool, studyOwner, canReadPaid, async request =>
    (await resolveAdministratorUser(toIdentityRequest(request.headers), identityProvider, roleManagementProvider)).kind === "authenticated", database);
  registerBilling(app, pool, async request => {
    const result = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    return result.kind === "authenticated" ? result.user : null;
  });

  app.get("/ready", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (pool && !readiness) {
      const probe = { text: "select 1", query_timeout: 1500 };
      readiness = pool.query(probe).then(() => true, () => false).finally(() => {
        setTimeout(() => { readiness = undefined; }, 1000).unref();
      });
    }
    if (!(await readiness)) return reply.code(503).send({ status: "unavailable" });
    return reply.send({ status: "ok" });
  });

  app.get("/health", async (_request, reply) => {
    const response = HealthResponseSchema.parse({
      checkedAt: new Date().toISOString(),
      environment: environment.NODE_ENV,
      service: "cediah-api",
      status: "ok",
      version: "0.1.0",
    });
    return reply.header("Cache-Control", "no-store").send(response);
  });

  app.get("/v1/auth/me", async (request, reply) => {
    const started = performance.now();
    const incoming = request.headers["x-correlation-id"];
    const reference = typeof incoming === "string" && /^[a-f0-9-]{36}$/i.test(incoming) ? incoming : request.id;
    const observe = (stage: "identity" | "roles" | "validation", status: number) => request.log.info({
      identity: { reference, requestId: request.id, stage, status, durationMs: Math.round(performance.now() - started) },
    }, "Identity read completed");
    reply.header("X-Request-Id", request.id);
    reply.header("X-Correlation-Id", reference);
    reply.header("Cache-Control", "private, no-store");
    const resolution = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    if (resolution.kind !== "authenticated") {
      observe("identity", resolution.kind === "unauthorized" ? 401 : 503);
      return sendUserResolutionError(resolution, reply);
    }

    let roles: Awaited<ReturnType<ContentProvider["getRoles"]>> = [];
    const roleReader = contentProvider ?? roleManagementProvider;
    if (roleReader) {
      try {
        roles = await roleReader.getRoles(resolution.user.id);
      } catch {
        observe("roles", 503);
        return reply.status(503).send({ error: "identity_unavailable" });
      }
    }

    const response = CurrentUserResponseSchema.safeParse({
      features: { guidedLearning: environment.guidedLearningEnabled === true },
      roles,
      user: resolution.user,
    });
    observe("validation", response.success ? 200 : 503);
    if (!response.success) return reply.status(503).send({ error: "identity_unavailable" });
    return reply.send(response.data);
  });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/v2/guided-learning/") || request.url.startsWith("/v2/editor/learning-paths")) {
      reply.header("Cache-Control", "private, no-store");
      if (!environment.guidedLearningEnabled || request.url.startsWith("/v2/editor/learning-paths") && !environment.guidedLearningV2Enabled) return reply.status(404).send({ error: "not_found" });
    }
  });
  if (environment.guidedLearningEnabled) {
    if (paymentRequired && pool) {
      app.addHook("preHandler", async (request, reply) => {
        const route = request.routeOptions.url;
        if (!route?.match(/^\/v[12]\/guided-learning\/attempts(\/|$)/)) return;
        const v2 = route.startsWith("/v2/");
        const args = route.endsWith("/attempts") ? request.body : request.params;
        const field = route.endsWith("/attempts") ? (v2 ? "enrollmentId" : "stepOptionId") : (v2 ? "id" : "attemptId");
        const id = z.object({ [field]: z.uuid() }).safeParse(args);
        if (!id.success || await canReadPaid(request)) return;
        const sources = v2
          ? `select b.source_content_id from learning_v2_bindings b
             join ${field === "id" ? "learning_v2_attempts" : "learning_enrollments"} a on a.path_version_id=b.path_version_id
             where a.id=$1`
          : field === "stepOptionId"
            ? "select source_content_id from learning_step_options where id=$1"
            : `select jsonb_array_elements_text(jsonb_path_query_array(manifest_json,'$.**.sourceContentId'))::uuid
               from learning_attempts where id=$1`;
        const restricted = await pool.query(
          `select 1 from content_items where requires_subscription and id in (${sources}) limit 1`, [id.data[field]]);
        if (restricted.rowCount) return reply.header("Cache-Control","private, no-store").code(402).send({ error: "subscription_required" });
      });
    }
    await registerLearningResourceRoutes(app, { database, identityProvider, canReadPaid, v2Allowlist: environment.guidedLearningV2Allowlist });
    await registerGuidedV2Routes(app, { identityProvider, canReadPaid,
      provider: dependencies.guidedLearningV2Provider ?? (database ? createGuidedV2HttpProvider(database, { assetStorage: contentAssetStorage }) : undefined),
      flags: { enabled: environment.guidedLearningV2Enabled === true, newEnrollments: environment.guidedLearningV2NewEnrollments === true,
        allowlist: environment.guidedLearningV2Allowlist } });
    if (environment.guidedLearningV2Enabled) await registerGuidedV2EditorImportRoutes(app, { identityProvider, contentProvider,
      provider: dependencies.guidedLearningV2EditorProvider ?? (database ? createPostgresGuidedLearningV2Provider(database, { assetStorage: contentAssetStorage }) : undefined) });
    if (environment.guidedLearningV2Enabled) await registerGuidedV2MetricsRoutes(app, { identityProvider, contentProvider,
      provider: database ? createPostgresGuidedV2MetricsService(database) : undefined });
    registerGuidedLearningObservability(app, dependencies.guidedLearningObserver);
    await registerGuidedLearningRoutes(app, {
      canReadPaid,
      identityProvider,
      provider: guidedLearningProvider,
    });
    await registerGuidedLearningEditorRoutes(app, {
      contentProvider,
      identityProvider,
      provider: guidedLearningProvider,
    });
  }

  app.get("/v1/learning/dashboard", async (request, reply) => {
    const resolution = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    if (resolution.kind !== "authenticated") return sendUserResolutionError(resolution, reply);
    if (!learningProvider) {
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "learning_unavailable" });
    }

    try {
      const response = await learningProvider.getStudentDashboard(resolution.user.id);
      return reply.header("Cache-Control", "no-store").send(response);
    } catch {
      request.log.error("Learning dashboard request failed");
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "learning_unavailable" });
    }
  });

  app.patch<{ Body: unknown; Params: { lessonId: string } }>(
    "/v1/learning/lessons/:lessonId/progress",
    async (request, reply) => {
      const resolution = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
      if (resolution.kind !== "authenticated") return sendUserResolutionError(resolution, reply);
      if (!learningProvider) {
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "learning_unavailable" });
      }

      const params = LessonProgressRouteParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }

      const input = UpdateLessonProgressRequestSchema.safeParse(request.body);
      if (!input.success) {
        return reply
          .status(400)
          .header("Cache-Control", "no-store")
          .send({ error: "invalid_lesson_progress" });
      }

      try {
        const progress = await learningProvider.updateLessonProgress({
          lessonId: params.data.lessonId,
          userId: resolution.user.id,
          watchedSeconds: input.data.watchedSeconds,
        });
        if (!progress) return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });

        const response = LessonProgressResponseSchema.parse(progress);
        return reply.header("Cache-Control", "no-store").send(response);
      } catch {
        request.log.error("Lesson-progress update failed");
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "learning_unavailable" });
      }
    },
  );

  app.get("/v1/subjects", async (request, reply) => {
    if (!subjectProvider) {
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }

    try {
      const subjects = await subjectProvider.listSubjects({ publishedOnly: true });
      return reply
        .header("Cache-Control", "public, max-age=30, stale-while-revalidate=120")
        .send(SubjectCatalogResponseSchema.parse({ subjects }));
    } catch {
      request.log.error("Published-subject request failed");
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }
  });

  app.get<{ Params: { slug: string } }>("/v1/subjects/:slug", async (request, reply) => {
    if (!subjectProvider || !contentProvider) {
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }

    const params = SubjectSlugParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
    }

    try {
      const subject = await subjectProvider.getSubjectBySlug(params.data.slug);
      if (!subject) return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      const items = await visible(await contentProvider.listPublished({ limit: 100, subjectId: subject.id }), request);
      return reply
        .header("Cache-Control", "private, no-store")
        .send(SubjectDetailResponseSchema.parse({ items, subject }));
    } catch {
      request.log.error("Published-subject detail request failed");
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }
  });
  app.get<{ Querystring: unknown }>("/v1/content", async (request, reply) => {
    if (!contentProvider) {
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "content_unavailable" });
    }

    const query = ContentListQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply
        .status(400)
        .header("Cache-Control", "no-store")
        .send({ error: "invalid_content_query" });
    }

    try {
      const items = await visible(await contentProvider.listPublished(query.data), request);
      const response = ContentCatalogResponseSchema.parse({ items });
      return reply
        .header("Cache-Control", "private, no-store")
        .send(response);
    } catch {
      request.log.error("Published-content request failed");
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "content_unavailable" });
    }
  });

  app.get<{ Params: { slug: string } }>("/v1/content/:slug", async (request, reply) => {
    if (!contentProvider) {
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "content_unavailable" });
    }

    const params = ContentSlugParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
    }

    try {
      const item = await contentProvider.getPublishedBySlug(params.data.slug);
      if (!item) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }

      reply.header("Cache-Control", "private, no-store");
      if (item.requiresSubscription && !await canReadPaid(request)) {
        return reply.code(402).send({ error: "subscription_required" });
      }
      return reply.send(ContentItemSchema.parse(item));
    } catch {
      request.log.error("Published-content detail request failed");
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "content_unavailable" });
    }
  });

  app.post<{ Params: { contentId: string } }>("/v1/content/:contentId/views", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const params = ContentIdParamsSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send({ error: "invalid_content_id" });
    const viewer = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    if (viewer.kind !== "authenticated") {
      return reply.status(viewer.kind === "unauthorized" ? 401 : 503).send({ error: viewer.kind });
    }
    if (!contentProvider?.recordView || !environment.auth?.secret) {
      return reply.status(503).send({ error: "views_unavailable" });
    }
    try {
      const viewerKey = createHmac("sha256", environment.auth.secret)
        .update(`content-view:${params.data.contentId}:${viewer.user.id}`)
        .digest("hex");
      const result = await contentProvider.recordView({ contentId: params.data.contentId, viewerKey, userId: viewer.user.id });
      if (result.status !== "success") return reply.status(404).send({ error: "not_found" });
      return reply.send(result.value);
    } catch {
      request.log.error("Content-view recording failed");
      return reply.status(503).send({ error: "views_unavailable" });
    }
  });

  app.get("/v1/me/content-access", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return { canReadPaid: await canReadPaid(request) };
  });

  app.get("/v1/me/last-read-guide", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const viewer = await resolveRequestUser(toIdentityRequest(request.headers), identityProvider);
    if (viewer.kind !== "authenticated") return sendUserResolutionError(viewer, reply);
    if (!contentProvider?.getLastReadGuide) return reply.status(503).send({ error: "content_unavailable" });
    try {
      const guide = await contentProvider.getLastReadGuide(viewer.user.id);
      if (guide?.requiresSubscription && !await canReadPaid(request)) return reply.send({ guide: null });
      return reply.send({ guide: guide ? ContentItemSchema.parse(guide) : null });
    } catch {
      request.log.error("Last-read guide request failed");
      return reply.status(503).send({ error: "content_unavailable" });
    }
  });

  app.get("/v1/editor/content", async (request, reply) => {
    const editor = await resolveEditorUser(
      toIdentityRequest(request.headers),
      identityProvider,
      contentProvider,
    );
    if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
    if (!editor.capabilities.canCreate && !editor.capabilities.canEditAll) {
      return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
    }

    try {
      const items = await contentProvider!.getWorkspace({
        actorUserId: editor.user.id,
        roles: editor.roles,
      });
      const subjects = subjectProvider
        ? await subjectProvider.listSubjects({ publishedOnly: false })
        : [];
      const topics = contentProvider!.listTopics
        ? await contentProvider!.listTopics()
        : [];
      return reply.header("Cache-Control", "no-store").send(
        ContentWorkspaceResponseSchema.parse({
          capabilities: { ...editor.capabilities, canUpload: false },
          items,
          roles: editor.roles,
          subjects,
          topics,
        }),
      );
    } catch (error) {
      request.log.error({ err: error }, "Content workspace request failed");
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "content_unavailable" });
    }
  });

  app.post<{ Body: unknown }>("/v1/editor/subjects", async (request, reply) => {
    const editor = await resolveEditorUser(
      toIdentityRequest(request.headers),
      identityProvider,
      contentProvider,
    );
    if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
    if (!editor.capabilities.canManageTaxonomy) {
      return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
    }
    if (!subjectProvider) {
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }

    const input = SubjectCreateRequestSchema.safeParse(request.body);
    if (!input.success) {
      return reply.status(400).header("Cache-Control", "no-store").send({ error: "invalid_subject" });
    }

    try {
      const result = await subjectProvider.createSubject({
        actorUserId: editor.user.id,
        name: input.data.name,
      });
      if (result.status !== "success") return sendSubjectMutationError(result.status, reply);
      return reply
        .status(201)
        .header("Cache-Control", "no-store")
        .send(SubjectResponseSchema.parse({ subject: result.value }));
    } catch (error) {
      request.log.error({ err: error }, "Subject creation failed");
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }
  });

  app.patch<{ Body: unknown; Params: { subjectId: string } }>(
    "/v1/editor/subjects/:subjectId",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canManageTaxonomy) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const editableSubjectProvider = subjectProvider as
        | Partial<ReturnType<typeof createPostgresSubjectProvider>>
        | undefined;
      if (!editableSubjectProvider?.updateSubject) {
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
      }

      const params = SubjectIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }
      const input = SubjectCreateRequestSchema.safeParse(request.body);
      if (!input.success) {
        return reply.status(400).header("Cache-Control", "no-store").send({ error: "invalid_subject" });
      }

      try {
        const result = await editableSubjectProvider.updateSubject({
          actorUserId: editor.user.id,
          name: input.data.name,
          subjectId: params.data.subjectId,
        });
        if (result.status !== "success") return sendSubjectMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(SubjectResponseSchema.parse({ subject: result.value }));
      } catch (error) {
        request.log.error({ err: error }, "Subject update failed");
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
      }
    },
  );

  app.delete<{ Params: { subjectId: string } }>(
    "/v1/editor/subjects/:subjectId",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canManageTaxonomy) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }
      if (!subjectProvider) {
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
      }

      const params = SubjectIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }

      try {
        const result = await subjectProvider.deleteSubject({
          actorUserId: editor.user.id,
          subjectId: params.data.subjectId,
        });
        if (result.status !== "success") return sendSubjectMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(DeletedSubjectSchema.parse(result.value));
      } catch (error) {
        request.log.error({ err: error }, "Subject deletion failed");
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
      }
    },
  );

  app.post<{ Body: unknown }>("/v1/editor/topics", async (request, reply) => {
    const editor = await resolveEditorUser(
      toIdentityRequest(request.headers),
      identityProvider,
      contentProvider,
    );
    if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
    if (!editor.capabilities.canManageTaxonomy) {
      return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
    }

    const input = ContentTopicCreateRequestSchema.safeParse(request.body);
    if (!input.success) {
      return reply.status(400).header("Cache-Control", "no-store").send({ error: "invalid_topic" });
    }

    const topicProvider = contentProvider as Partial<PostgresContentProvider> | undefined;
    if (!topicProvider?.createTopic) {
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }

    try {
      const result = await topicProvider.createTopic({
        actorUserId: editor.user.id,
        name: input.data.name,
        roles: editor.roles,
        subjectIds: input.data.subjectIds,
      });
      if (result.status === "forbidden") {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }
      if (result.status === "conflict") {
        return reply.status(409).header("Cache-Control", "no-store").send({ error: "topic_conflict" });
      }
      if (result.status === "not_found") {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }
      return reply
        .status(201)
        .header("Cache-Control", "no-store")
        .send(ContentTopicResponseSchema.parse({ topic: result.value }));
    } catch (error) {
      request.log.error({ err: error }, "Content topic creation failed");
      return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
    }
  });

  app.post<{ Body: unknown }>("/v1/editor/content", async (request, reply) => {
    const editor = await resolveEditorUser(
      toIdentityRequest(request.headers),
      identityProvider,
      contentProvider,
    );
    if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
    if (!editor.capabilities.canCreate) {
      return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
    }

    const draft = ContentDraftSchema.safeParse(request.body);
    if (!draft.success) {
      return reply
        .status(400)
        .header("Cache-Control", "no-store")
        .send({ error: "invalid_content" });
    }
    if (draft.data.kind === "topic" && !editor.capabilities.canManageTaxonomy) {
      return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
    }

    try {
      const result = await contentProvider!.createContent({
        actorUserId: editor.user.id,
        draft: draft.data,
        roles: editor.roles,
      });
      if (result.status !== "success") return sendContentMutationError(result.status, reply);

      return reply
        .status(201)
        .header("Cache-Control", "no-store")
        .send(ContentItemSchema.parse(result.value));
    } catch (error) {
      request.log.error({ err: error }, "Content creation failed");
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "content_unavailable" });
    }
  });

  app.patch<{ Body: unknown; Params: { contentId: string } }>(
    "/v1/editor/content/:contentId/subjects",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canEditAll) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }
      if (!contentProvider?.assignSubjects) {
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
      }

      const params = ContentIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }
      const assignment = ContentSubjectAssignmentRequestSchema.safeParse(request.body);
      if (!assignment.success) {
        return reply.status(400).header("Cache-Control", "no-store").send({ error: "invalid_subject" });
      }

      try {
        const result = await contentProvider.assignSubjects({
          actorUserId: editor.user.id,
          contentId: params.data.contentId,
          roles: editor.roles,
          subjectIds: assignment.data.subjectIds,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(ContentItemSchema.parse(result.value));
      } catch (error) {
        request.log.error({ err: error }, "Content subject assignment failed");
        return reply.status(503).header("Cache-Control", "no-store").send({ error: "content_unavailable" });
      }
    },
  );
  app.patch<{ Body: unknown; Params: { contentId: string } }>(
    "/v1/editor/content/:contentId",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canCreate && !editor.capabilities.canEditAll) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const params = ContentIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }
      const draft = ContentDraftSchema.safeParse(request.body);
      if (!draft.success) {
        return reply
          .status(400)
          .header("Cache-Control", "no-store")
          .send({ error: "invalid_content" });
      }
      if (draft.data.kind === "topic" && !editor.capabilities.canManageTaxonomy) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      try {
        const result = await contentProvider!.updateContent({
          actorUserId: editor.user.id,
          contentId: params.data.contentId,
          draft: draft.data,
          roles: editor.roles,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(ContentItemSchema.parse(result.value));
      } catch (error) {
        request.log.error({ err: error }, "Content update failed");
        return reply
          .status(503)
          .header("Cache-Control", "no-store")
          .send({ error: "content_unavailable" });
      }
    },
  );

  app.delete<{ Params: { contentId: string } }>(
    "/v1/editor/content/:contentId",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canDeleteContent) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const params = ContentIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }

      try {
        const result = await contentProvider!.deleteContent({
          actorUserId: editor.user.id,
          contentId: params.data.contentId,
          roles: editor.roles,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(DeletedContentSchema.parse(result.value));
      } catch {
        request.log.error("Content deletion failed");
        return reply
          .status(503)
          .header("Cache-Control", "no-store")
          .send({ error: "content_unavailable" });
      }
    },
  );

  app.post<{ Body: unknown; Params: { contentId: string } }>(
    "/v1/editor/content/:contentId/transition",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canCreate && !editor.capabilities.canEditAll) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const params = ContentIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }
      const transition = ContentTransitionRequestSchema.safeParse(request.body);
      if (!transition.success) {
        return reply
          .status(400)
          .header("Cache-Control", "no-store")
          .send({ error: "invalid_content_transition" });
      }

      try {
        const result = await contentProvider!.transitionContent({
          actorUserId: editor.user.id,
          contentId: params.data.contentId,
          roles: editor.roles,
          status: transition.data.status,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(ContentItemSchema.parse(result.value));
      } catch {
        request.log.error("Content transition failed");
        return reply
          .status(503)
          .header("Cache-Control", "no-store")
          .send({ error: "content_unavailable" });
      }
    },
  );

  app.post<{ Body: unknown; Params: { contentId: string } }>(
    "/v1/editor/content/:contentId/assets",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canUpload) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const params = ContentIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }
      const file = ContentAssetUploadRequestSchema.safeParse(request.body);
      if (!file.success) {
        return reply
          .status(400)
          .header("Cache-Control", "no-store")
          .send({ error: "invalid_content_asset" });
      }

      try {
        const result = await contentProvider!.createAssetUpload({
          actorUserId: editor.user.id,
          contentId: params.data.contentId,
          file: file.data,
          roles: editor.roles,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .status(201)
          .header("Cache-Control", "no-store")
          .send(ContentAssetUploadResponseSchema.parse(result.value));
      } catch {
        request.log.error("Content-asset upload provisioning failed");
        return reply
          .status(503)
          .header("Cache-Control", "no-store")
          .send({ error: "content_unavailable" });
      }
    },
  );

  app.post<{ Params: { assetId: string } }>(
    "/v1/editor/assets/:assetId/finalize",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canUpload) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const params = ContentAssetIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }

      try {
        const result = await contentProvider!.finalizeAsset({
          actorUserId: editor.user.id,
          assetId: params.data.assetId,
          roles: editor.roles,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(ContentAssetSchema.parse(result.value));
      } catch {
        request.log.error("Content-asset finalization failed");
        return reply
          .status(503)
          .header("Cache-Control", "no-store")
          .send({ error: "content_unavailable" });
      }
    },
  );

  app.delete<{ Params: { assetId: string } }>(
    "/v1/editor/assets/:assetId",
    async (request, reply) => {
      const editor = await resolveEditorUser(
        toIdentityRequest(request.headers),
        identityProvider,
        contentProvider,
      );
      if (editor.kind !== "authenticated") return sendEditorResolutionError(editor, reply);
      if (!editor.capabilities.canUpload) {
        return reply.status(403).header("Cache-Control", "no-store").send({ error: "forbidden" });
      }

      const params = ContentAssetIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "not_found" });
      }

      try {
        const result = await contentProvider!.deleteAsset({
          actorUserId: editor.user.id,
          assetId: params.data.assetId,
          roles: editor.roles,
        });
        if (result.status !== "success") return sendContentMutationError(result.status, reply);
        return reply
          .header("Cache-Control", "no-store")
          .send(ContentItemSchema.parse(result.value));
      } catch {
        request.log.error("Content-asset deletion failed");
        return reply
          .status(503)
          .header("Cache-Control", "no-store")
          .send({ error: "content_unavailable" });
      }
    },
  );

  app.get<{ Querystring: unknown }>("/v1/admin/roles", async (request, reply) => {
    const administrator = await resolveAdministratorUser(
      toIdentityRequest(request.headers),
      identityProvider,
      roleManagementProvider,
    );
    if (administrator.kind !== "authenticated") {
      return sendAdministratorResolutionError(administrator, reply);
    }

    const query = AdminRoleLookupQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply
        .status(400)
        .header("Cache-Control", "no-store")
        .send({ error: "invalid_role_lookup" });
    }

    try {
      const user = await roleManagementProvider!.lookupUserByEmail(query.data.email);
      if (!user) {
        return reply.status(404).header("Cache-Control", "no-store").send({ error: "user_not_found" });
      }
      return reply
        .header("Cache-Control", "no-store")
        .send(AdminRoleResponseSchema.parse({ user }));
    } catch {
      request.log.error("Administrator role lookup failed");
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "role_management_unavailable" });
    }
  });

  app.post<{ Body: unknown }>("/v1/admin/roles", async (request, reply) => {
    const administrator = await resolveAdministratorUser(
      toIdentityRequest(request.headers),
      identityProvider,
      roleManagementProvider,
    );
    if (administrator.kind !== "authenticated") {
      return sendAdministratorResolutionError(administrator, reply);
    }

    const input = AdminRoleMutationRequestSchema.safeParse(request.body);
    if (!input.success) {
      return reply
        .status(400)
        .header("Cache-Control", "no-store")
        .send({ error: "invalid_role_assignment" });
    }

    try {
      const result = await roleManagementProvider!.mutateRole({
        ...input.data,
        actorUserId: administrator.user.id,
      });
      if (result.status !== "success") return sendRoleManagementError(result.status, reply);
      return reply
        .header("Cache-Control", "no-store")
        .send(AdminRoleResponseSchema.parse({ user: result.value }));
    } catch {
      request.log.error("Administrator role mutation failed");
      return reply
        .status(503)
        .header("Cache-Control", "no-store")
        .send({ error: "role_management_unavailable" });
    }
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({ error: "not_found" });
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    request.log.error({ err: error }, "Request failed");
    return reply.status(error.statusCode ?? 500).send({
      error: error.statusCode && error.statusCode < 500 ? error.name : "internal_error",
    });
  });

  return app;
}
