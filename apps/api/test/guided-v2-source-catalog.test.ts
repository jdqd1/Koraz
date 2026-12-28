import { readFile } from "node:fs/promises";
import Fastify from "fastify";
import { Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type CompiledQuery, type DatabaseConnection, type QueryResult } from "kysely";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { V2HttpContracts, type ContentProvider, type IdentityProvider, type PlatformRole } from "@cediah/contracts";
import { createGuidedV2Database, v2Id } from "./helpers/guided-v2-db.js";
import type { CediahDatabase } from "../src/db/database.js";
import { hashLearningSnapshot } from "../src/guided-learning/snapshot-hash.js";
import { createPostgresGuidedLearningV2Provider } from "../src/providers/postgres-guided-learning-v2.js";
import { registerGuidedV2EditorImportRoutes } from "../src/guided-learning/v2/editor-routes.js";
import { guideSectionsV2, guideSnapshotSectionsV2 } from "../src/guided-learning/v2/source-sections.js";
import { guideAdapter } from "../src/guided-learning/adapters/guide.js";

describe("T024 editorial source catalogue", () => {
  let pg: PGlite, db: Kysely<CediahDatabase>, app: ReturnType<typeof Fastify>, provider: ReturnType<typeof createPostgresGuidedLearningV2Provider>;
  let roles: PlatformRole[] = ["content_creator"];
  const payload = { projection: "guide", sourceContentId: v2Id(10), sourceVersion: 1, title: "Guía vigente", content: { document: null, sections: [{ heading: "Primera sección", body: "SYNTHETIC_SOURCE_TEXT_NEVER_IN_CATALOG" }, { heading: "Otra sección", body: "Otro fragmento" }] } };
  const hash = hashLearningSnapshot(payload);
  const legacy = { title: "Guía conservada", originalDocumentSha256: "c".repeat(64), text: "# Guía conservada\n\n## Primera sección\n\nFragmento original.\n\n```text\n## Esto no es otra sección\n```\n\n## Segunda sección\n\nOtro fragmento original." };
  beforeAll(async () => {
    pg = await createGuidedV2Database();
    await pg.exec(await readFile(new URL("../../../database/migrations/0043_learning_path_trash.sql", import.meta.url), "utf8"));
    // The isolated schema stops at 0035, before the subscription column of 0042.
    await pg.exec("alter table public.content_items add column requires_subscription boolean not null default false");
    const connection: DatabaseConnection = { async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> { const result = await pg.query<R>(query.sql, [...query.parameters]); return { rows: result.rows, numAffectedRows: BigInt(result.affectedRows ?? 0) }; }, async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> { yield { rows: [] }; } };
    db = new Kysely<CediahDatabase>({ dialect: { createAdapter: () => new PostgresAdapter(), createIntrospector: (d) => new PostgresIntrospector(d), createQueryCompiler: () => new PostgresQueryCompiler(), createDriver: () => ({ acquireConnection: async () => connection, beginTransaction: async () => { await pg.exec("begin"); }, commitTransaction: async () => { await pg.exec("commit"); }, rollbackTransaction: async () => { await pg.exec("rollback"); }, destroy: async () => {}, init: async () => {}, releaseConnection: async () => {} }) } });
    await pg.query("insert into auth_users(id,name,email) values($1,'Editor','t024@example.test'),($2,'Other','other-t024@example.test')", [v2Id(1), v2Id(2)]);
    for (const [n, title, status, visibility, owner] of [[10, "Guía vigente", "published", "catalog", 2], [11, "Guía propia", "draft", "guided_only", 1], [12, "Guía ajena privada", "draft", "guided_only", 2], [13, "Guía retirada", "archived", "catalog", 1], [14, "Guía cambiada", "published", "catalog", 2], [15, "Guía sin revisión", "published", "catalog", 2], [16, "Guía corrupta", "published", "catalog", 2], [17, "Guía recurso retirado", "published", "catalog", 2], [18, "Guía conservada", "published", "catalog", 2]]) {
      await pg.query("insert into content_items(id,kind,slug,title,summary,topic,status,catalog_visibility,author_user_id,published_at,published_by) values($1,'guide',$2,$3,'Fixture','Tema',$4,$5,$6,$7,$8)", [v2Id(Number(n)), `t024-${n}`, title, status, visibility, v2Id(Number(owner)), status === "published" ? new Date() : null, status === "published" ? v2Id(Number(owner)) : null]);
    }
    await pg.query("insert into content_items(id,kind,slug,title,summary,topic,author_user_id) values($1,'topic','t024-topic','Tema propio','Fixture','Tema',$2)", [v2Id(20), v2Id(1)]);
    for (const n of [10, 11, 12, 13, 14, 16, 17, 18]) {
      await pg.query("insert into learning_resources(id,source_content_id,projection,adapter_key,retired_at) values($1,$2,'guide','guide-adapter',$3)", [v2Id(n + 100), v2Id(n), n === 17 ? new Date() : null]);
      const snapshot = n === 18 ? legacy : payload;
      await pg.query("insert into learning_resource_revisions(id,resource_id,revision_number,source_version,adapter_version,schema_version,payload_json,payload_hash) values($1,$2,1,1,1,1,$3,$4)", [v2Id(n + 200), v2Id(n + 100), snapshot, n === 16 ? "b".repeat(64) : hashLearningSnapshot(snapshot)]);
    }
    await pg.query("update content_items set version=2 where id=$1", [v2Id(14)]);
    provider = createPostgresGuidedLearningV2Provider(db);
    app = Fastify();
    await registerGuidedV2EditorImportRoutes(app, { provider, identityProvider: { getUser: async (request) => request.authorization ? { id: v2Id(1) } : null } as IdentityProvider, contentProvider: { getRoles: async () => roles } as unknown as ContentProvider });
  }, 120000);
  afterAll(async () => { await app?.close(); await db?.destroy(); await pg?.close(); });
  it("lists authorized names and actual current hashes without document bodies or writes", async () => {
    const before = (await pg.query("select count(*)::int n from learning_resource_revisions")).rows;
    const catalog = await provider.listEditorSourceCatalog({ actorUserId: v2Id(1), canEditAll: false, limit: 100 });
    expect(catalog.items.map((item) => item.title)).not.toContain("Guía ajena privada");
    expect(catalog.items.map((item) => item.title)).not.toContain("Guía retirada");
    expect(catalog.items.find((item) => item.title === "Guía vigente")?.revision).toEqual({ resourceRevisionId: v2Id(210), revisionNumber: 1, documentSha256: hash });
    expect(catalog.items.find((item) => item.title === "Guía propia")?.revision).not.toBeNull();
    for (const title of ["Guía cambiada", "Guía sin revisión", "Guía corrupta", "Guía recurso retirado"]) expect(catalog.items.find((item) => item.title === title)?.revision).toBeNull();
    expect(catalog.topics).toEqual([{ id: v2Id(20), title: "Tema propio" }]);
    expect(JSON.stringify(catalog)).not.toContain(payload.content.sections[0]!.body);
    expect((await pg.query("select count(*)::int n from learning_resource_revisions")).rows).toEqual(before);
  });
  it("compares the complete canonical document, title and identity when the publication version changes", async () => {
    const current = async () => (await provider.listEditorSourceCatalog({ actorUserId: v2Id(1), canEditAll: false, limit: 100 }))
      .items.find(item => item.sourceContentId === v2Id(10))?.revision;
    try {
      await pg.query("update content_items set version=3, content=$2 where id=$1", [v2Id(10), payload.content]);
      expect(await current()).toMatchObject({ documentSha256: hash });
      await pg.query("update content_items set title='Nueva guía', version=4 where id=$1", [v2Id(10)]);
      expect(await current()).toBeNull();
      await pg.query("update content_items set title=$2,content=$3,version=5 where id=$1",
        [v2Id(10), payload.title, { sections: payload.content.sections.slice(0, 1) }]);
      expect(await current()).toBeNull();
    } finally {
      await pg.query("update content_items set title=$2,content='{}',version=1 where id=$1", [v2Id(10), payload.title]);
    }
  });
  it("finds specific sections without disclosing private or premium resources", async () => {
    const input = { actorUserId: v2Id(1), canEditAll: true, scope: "resources" as const, limit: 1 };
    await pg.query("insert into guide_sections(content_item_id,anchor,heading,heading_key,node_path,ordinal,level) values($1,'arteria-maxilar','Arteria maxilar','arteria maxilar','0',0,2)", [v2Id(10)]);
    const catalog = await provider.listEditorSourceCatalog({ ...input, q: "maxilar" });
    expect(catalog.resources).toMatchObject([{ contentId: v2Id(10), anchor: "arteria-maxilar" }]);
    expect((await provider.listEditorSourceCatalog({ ...input, q: "privada" })).resources).toEqual([]);
    await pg.query("update content_items set requires_subscription=true where id=$1", [v2Id(10)]);
    expect((await provider.listEditorSourceCatalog({ ...input, q: "maxilar" })).resources).toEqual([]);
    await pg.query("update content_items set requires_subscription=false where id=$1", [v2Id(10)]);
  });
  it("paginates deterministically and filters a literal search; reviewer can read private guides", async () => {
    const first = await provider.listEditorSourceCatalog({ actorUserId: v2Id(1), canEditAll: false, limit: 2 });
    const next = await provider.listEditorSourceCatalog({ actorUserId: v2Id(1), canEditAll: false, limit: 2, cursor: first.nextCursor! });
    expect(first.items.map((item) => item.sourceContentId).some((id) => next.items.some((item) => item.sourceContentId === id))).toBe(false);
    expect((await provider.listEditorSourceCatalog({ actorUserId: v2Id(1), canEditAll: true, limit: 100, q: "ajena" })).items).toHaveLength(1);
    expect((await provider.listEditorSourceCatalog({ actorUserId: v2Id(1), canEditAll: false, limit: 100, q: "%" })).items).toHaveLength(0);
  });
  it("checks session/role/query and returns the strict DTO privately", async () => {
    const url = V2HttpContracts.editorSourceCatalog.path;
    expect((await app.inject({ url })).statusCode).toBe(401);
    roles = ["student"]; expect((await app.inject({ url, headers: { authorization: "editor" } })).statusCode).toBe(403);
    roles = ["content_creator"];
    for (const query of ["?limit=101", "?cursor=bad", "?role=administrator"]) expect((await app.inject({ url: `${url}${query}`, headers: { authorization: "editor" } })).statusCode).toBe(400);
    const read = await app.inject({ url, headers: { authorization: "editor" } });
    expect(read.statusCode).toBe(200); expect(read.headers["cache-control"]).toBe("private, no-store");
    expect(V2HttpContracts.editorSourceCatalog.response.safeParse(read.json()).success).toBe(true);
  });
  it("protects the v2 route workspace with a real session and editorial role", async () => {
    const url = "/v2/editor/learning-paths";
    expect((await app.inject({ url })).statusCode).toBe(401);
    roles = ["student"];
    expect((await app.inject({ url, headers: { authorization: "editor" } })).statusCode).toBe(403);
    roles = ["content_creator"];
    const read = await app.inject({ url, headers: { authorization: "editor" } });
    expect(read.statusCode).toBe(200);
    expect(read.headers["cache-control"]).toBe("private, no-store");
    expect(read.json()).toEqual({ items: [] });
  });
  it("reads the pinned revision privately, rejects inaccessible or corrupt sources and never writes", async () => {
    const url = (id: string) => `/v2/editor/learning-paths/source-sections/${id}`;
    const headers = { authorization: "editor" };
    expect((await app.inject({ url: url(v2Id(210)) })).statusCode).toBe(401);
    roles = ["student"];
    expect((await app.inject({ url: url(v2Id(210)), headers })).statusCode).toBe(403);
    roles = ["content_creator"];
    expect((await app.inject({ url: url("invalid"), headers })).statusCode).toBe(400);
    for (const key of [212, 213, 217, 999]) expect((await app.inject({ url: url(v2Id(key)), headers })).statusCode).toBe(404);
    expect((await app.inject({ url: url(v2Id(216)), headers })).statusCode).toBe(409);
    const before = (await pg.query("select count(*)::int n from learning_resource_revisions")).rows;
    await pg.query("update content_items set title='Título posterior', version=2 where id=$1", [v2Id(10)]);
    const read = await app.inject({ url: url(v2Id(210)), headers });
    expect(read.statusCode).toBe(200);
    expect(read.headers["cache-control"]).toBe("private, no-store");
    expect(read.json()).toEqual({ sourceContentId: v2Id(10), resourceRevisionId: v2Id(210), title: "Guía vigente", documentSha256: hash, sections: payload.content.sections });
    expect((await pg.query("select count(*)::int n from learning_resource_revisions")).rows).toEqual(before);
  });
  it("previews a guide with only a rich document without dropping its text", () => {
    const content = guideAdapter.parse({ document: { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Relaciones" }] }, { type: "paragraph", content: [{ type: "text", text: "Una relación " }, { type: "text", text: "importante." }] }] }, sections: [] });
    expect(guideSectionsV2(content)).toEqual([{ heading: "Relaciones", body: "Una relación importante." }]);
  });
  it("reads original text snapshots by section without weakening integrity or modifying the revision", async () => {
    const before = await pg.query("select payload_json,payload_hash from learning_resource_revisions where id=$1", [v2Id(218)]);
    const url = `/v2/editor/learning-paths/source-sections/${v2Id(218)}`;
    const read = await app.inject({ url, headers: { authorization: "editor" } });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ title: legacy.title, documentSha256: hashLearningSnapshot(legacy), sections: [{ heading: "Primera sección", body: "Fragmento original.\n\n```text\n## Esto no es otra sección\n```" }, { heading: "Segunda sección", body: "Otro fragmento original." }] });
    expect((await pg.query("select payload_json,payload_hash from learning_resource_revisions where id=$1", [v2Id(218)])).rows).toEqual(before.rows);
    expect(guideSnapshotSectionsV2({ ...legacy, originalDocumentSha256: "inventado" }, v2Id(18))).toBeNull();
    const windows = guideSnapshotSectionsV2({ ...legacy, text: legacy.text.replace(/\n/g, "\r\n") }, v2Id(18));
    expect(windows!.sections[0]!.body).toBe(read.json().sections[0].body.replace(/\n/g, "\r\n"));
    expect(guideSnapshotSectionsV2({ ...payload, sourceContentId: v2Id(999) }, v2Id(10))).toBeNull();
    await pg.query("insert into learning_resource_revisions(id,resource_id,revision_number,source_version,adapter_version,schema_version,payload_json,payload_hash) values($1,$2,2,2,1,1,$3,$4)", [v2Id(238), v2Id(118), { ...legacy, text: "Texto cambiado" }, hashLearningSnapshot(legacy)]);
    expect((await app.inject({ url: `/v2/editor/learning-paths/source-sections/${v2Id(238)}`, headers: { authorization: "editor" } })).statusCode).toBe(409);
  });
});
