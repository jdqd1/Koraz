import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import sharp from "sharp";
import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { expect, it } from "vitest";
import { createPostgresDatabase } from "../src/db/database.js";
import { deleteRemovedImages, retainImages } from "../src/guide-image-cleanup.js";
import { guideImages, publishedImage } from "../src/guide-images.js";
import { ContentAssetUploadRequestSchema, RichTextDocumentSchema } from "@cediah/contracts";

it("converts only permitted images, protects drafts and serves published variants", async () => {
  const root = await mkdtemp(join(tmpdir(), "koraz-images-"));
  const app = Fastify();
  let published = false;
  const pg = new PGlite();
  const db = createPostgresDatabase({
    connect: async () => ({ query: (query: string, values: unknown[]) => pg.query(query, values), release() {} }),
    end: async () => pg.close(),
  } as unknown as Pool);
  try {
    await pg.exec("create table content_items(content jsonb); create table learning_resource_revisions(payload_json jsonb); create table learning_path_versions(definition_v2_json jsonb); create table content_assets(storage_path text); create table bank_items(image text,question jsonb); create table bank_revisions(image text,question jsonb)");
    await app.register(guideImages, {
      root, database: db,
      editor: async ({ headers }) => headers.authorization ? { id: headers.authorization, all: headers.authorization === "admin" } : null,
      published: async () => published,
      references: async () => [],
    });
    const payload = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "red" } })
      .jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const headers = { authorization: "owner", "content-type": "image/jpeg" };
    const upload = { method: "POST" as const, url: "/v1/guide-images", headers, payload };
    expect((await app.inject({ ...upload, headers: { "content-type": "image/jpeg" } })).statusCode).toBe(403);
    expect((await app.inject({ ...upload, payload: Buffer.from("invalid") })).statusCode).toBe(422);
    expect((await app.inject({ ...upload, payload: Buffer.alloc(8 * 1024 ** 2 + 1) })).statusCode).toBe(413);
    const response = await app.inject(upload);
    expect(response.statusCode).toBe(201);
    const attrs = response.json();
    expect(attrs).toMatchObject({ width: 900, height: 1200 });
    RichTextDocumentSchema.parse({ type: "doc", content: [{ type: "image", attrs }] });
    await pg.exec(`alter table content_items add column id int, add column title text, add column topic text,
        add column kind text, add column status text, add column author_user_id text;
      create table content_subjects(content_item_id int, subject_id int, catalog_unit_id int);
      create table subjects(id int,name text);
      create table learning_catalog_units(id int,name text);
      create table learning_paths(id int,title text,catalog_subject_id int,topic_content_id int,trashed_at timestamptz,created_by text);
      alter table learning_path_versions add column path_id int;
      alter table bank_items add column id int, add column archived boolean;
      create table bank_locations(id int,subject text,topic text);
      create table bank_folders(subject text,topic text,unit text);
      insert into subjects values(1,'Anatomía');
      insert into learning_catalog_units values(1,'Tronco');
      insert into content_items(id,title,kind) values(1,'Tórax','topic');
      insert into content_subjects values(1,1,1),(2,1,null)`);
    await pg.query("insert into content_items values ($1,2,'Figura','Tórax','guide','draft','owner')",
      [JSON.stringify({document:{content:[{type:"image",attrs}]}})]);
    const library = "/v1/guide-images/library";
    expect((await app.inject({url:library})).statusCode).toBe(403);
    expect((await app.inject({url:library,headers:{authorization:"other"}})).json()).toEqual([]);
    expect((await app.inject({url:library,headers})).json()).toEqual([
      {subject:"Anatomía",unit:"Tronco",topic:"Tórax",title:"Figura",src:attrs.src},
    ]);
    await pg.exec("delete from content_items");
    const url = attrs.src.replace("/api/", "/v1/");
    expect((await app.inject({ url })).statusCode).toBe(404);
    expect((await app.inject({ url, headers: { authorization: "other" } })).statusCode).toBe(404);
    const image = await app.inject({ url, headers: { authorization: "owner" } });
    expect(image.headers["cache-control"]).toContain("no-store");
    const metadata = await sharp(image.rawPayload).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 900, height: 1200 });
    expect(metadata.exif).toBeUndefined();
    expect((await app.inject({ url: url + "/composition", headers: { authorization: "other" } })).statusCode).toBe(404);
    expect((await app.inject({ url: url + "/composition", headers })).json()).toEqual({ base: attrs.src, scene: null });
    const line = { type: "Path", left: 5, top: 0, width: 10, height: 0, scaleX: 1, scaleY: 1, angle: 0,
      flipX: false, flipY: false, opacity: 1, fill: "transparent", backgroundColor: "", stroke: "#175cca",
      strokeWidth: 2, strokeLineCap: "round", strokeUniform: true, strokeDashArray: null, path: [["M", 0, 0], ["L", 10, 0]] };
    const drawing = { base: attrs.src, scene: { version: 2, image: { locked: true, angle: 37.5, scale: .8, x: -12, y: 36 },
      anchors: [{ line: 1, end: 0, target: 0, point: 1 }], groups: [[0, 1]], crop: null,
      objects: [line, { ...line, left: 15 }] },
      image: "data:image/webp;base64," + image.rawPayload.toString("base64") };
    const post = { method: "POST" as const, url: "/v1/guide-images", headers: { authorization: "owner" }, payload: drawing };
    expect((await app.inject({ ...post, headers: { authorization: "other" } })).statusCode).toBe(403);
    expect((await app.inject({ ...post, payload: { ...drawing, scene: { crop: null, objects: [{ type: "Image" }] } } })).statusCode).toBe(422);
    for (const groups of [[[0, 0]], [[0, 2]], [[0, 1], [1, 0]]]) {
      const payload = { ...drawing, scene: { ...drawing.scene, groups } };
      expect((await app.inject({ ...post, payload })).statusCode).toBe(422);
    }
    for (const transform of [{ angle: 360, scale: 1 }, { angle: 0, scale: 0 }]) {
      const payload = { ...drawing, scene: { ...drawing.scene, image: transform } };
      expect((await app.inject({ ...post, payload })).statusCode).toBe(422);
    }
    const result = await app.inject(post);
    expect(result.statusCode).toBe(201);
    const edited = result.json().src.replace("/api/", "/v1/");
    expect(edited).not.toBe(url);
    expect((await app.inject({ url: edited + "/composition", headers })).json()).toEqual({ base: attrs.src, scene: drawing.scene });
    const storage = "/v1/guide-images/storage";
    expect((await app.inject({ url: storage, headers })).statusCode).toBe(403);
    const report = await app.inject({ url: storage, headers: { authorization: "admin" } });
    expect(report.json().images).toHaveLength(2);
    expect(report.json().images).toContainEqual(expect.objectContaining({ src: attrs.src, derivatives: 1,
      full: image.rawPayload.length, bytes: expect.any(Number) }));
    published = true;
    expect((await app.inject({ url: edited + "/composition" })).statusCode).toBe(404);
    const small = await app.inject({ url: url + "?size=small" });
    expect(small.headers["content-type"]).toBe("image/webp");
    expect((await sharp(small.rawPayload).metadata()).width).toBe(800);
    const draftUrl = (await app.inject(upload)).json().src.replace("/api/", "/v1/");
    expect((await app.inject({ method: "DELETE", url: draftUrl, headers: { authorization: "other" } })).statusCode).toBe(404);
    await pg.query("insert into bank_items values ($1)", [draftUrl.replace("/v1/","/api/")]);
    expect((await app.inject({ method: "DELETE", url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(204);
    expect((await app.inject({ url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(200);
    await pg.query("update bank_items set image=null, question=$1", [JSON.stringify({explanationImages:[draftUrl.replace("/v1/","/api/")]})]);
    expect((await app.inject({ method: "DELETE", url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(204);
    expect((await app.inject({ url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(200);
    await pg.exec("delete from bank_items");
    await pg.query("insert into bank_revisions(question) values ($1)", [JSON.stringify({moreImages:[draftUrl.replace("/v1/","/api/")]})]);
    expect((await app.inject({ method: "DELETE", url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(204);
    expect((await app.inject({ url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(200);
    await pg.exec("delete from bank_revisions");
    expect((await app.inject({ method: "DELETE", url: draftUrl, headers: { authorization: "owner" } })).statusCode).toBe(204);
    expect((await app.inject({ url: draftUrl })).statusCode).toBe(404);
    const base = { type: "image", attrs };
    const version = { type: "image", attrs: result.json() };
    await pg.query("insert into content_items values ($1)", [JSON.stringify({ document: version })]);
    await deleteRemovedImages(db, root, [base, version], null);
    expect((await app.inject({ url })).statusCode).toBe(200);
    expect((await app.inject({ url: edited })).statusCode).toBe(200);
    await pg.exec("delete from content_items");
    await deleteRemovedImages(db, root, [version, version], [version]);
    expect((await app.inject({ url: edited })).statusCode).toBe(200);
    await deleteRemovedImages(db, root, [version], []);
    expect((await app.inject({ url: edited })).statusCode).toBe(404);
    expect((await app.inject({ url })).statusCode).toBe(404);
    expect(await db.transaction().execute(tx => retainImages(tx, root, base))).toBe(false);

    expect(ContentAssetUploadRequestSchema.safeParse({
      fileName: "old.jpg", kind: "image", mimeType: "image/jpeg", fileSizeBytes: 10,
    }).success).toBe(false);
  } finally {
    await app.close();
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

it("indexes only images from public catalog guides, including nested nodes", async () => {
  const db = new PGlite();
  try {
    await db.exec("create table content_items(kind text, status text, catalog_visibility text, content jsonb)");
    await db.exec(await readFile("../../database/migrations/0041_guide_image_lookup.sql", "utf8"));
    const src = "/api/guide-images/7927c987-fd60-427b-826e-2ff05571b91e";
    const doc = { document: { type: "doc", content: [{ type: "blockquote", content: [{ type: "image", attrs: { src } }] }] } };
    await db.query("insert into content_items values ('guide','draft','catalog',$1)", [JSON.stringify(doc)]);
    const pool = { query: async (sql: string, values: string[]) => ({ rowCount: (await db.query(sql, values)).rows.length }) } as unknown as Pool;
    expect(await publishedImage(pool, src)).toBe(false);
    await db.exec("update content_items set status='published'");
    expect(await publishedImage(pool, src)).toBe(true);
    expect(await publishedImage(pool, src + "x")).toBe(false);
    await db.exec("update content_items set catalog_visibility='hidden'");
    expect(await publishedImage(pool, src)).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);

it("compresses PNG and JPEG to WebP and preserves transparency", async () => {
  const root = await mkdtemp(join(tmpdir(), "koraz-webp-"));
  const app = Fastify();
  try {
    await app.register(guideImages, { root, editor: async () => ({ id: "test", all: true }), published: async () => false });
    const pixels = Buffer.alloc(420 * 300 * 4);
    let seed = 71;
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = (i / 4) % 256;
      pixels[i + 1] = Math.round(127 + 125 * Math.sin(i / 55));
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels[i + 2] = seed >>> 24;
      pixels[i + 3] = i < 400 ? 0 : 255;
    }
    const source = sharp(pixels, { raw: { width: 420, height: 300, channels: 4 } });
    for (const type of ["png", "jpeg"] as const) {
      const payload = await source.clone().toFormat(type).toBuffer();
      const response = await app.inject({ method: "POST", url: "/v1/guide-images",
        headers: { "content-type": "image/" + type }, payload });
      expect(response.statusCode).toBe(201);
      const { src } = response.json();
      const data = await readFile(join(root, src.split("/").pop(), "full.webp"));
      expect(await sharp(data).metadata()).toMatchObject({ format: "webp", width: 420, height: 300, hasAlpha: type === "png" });
      if (type === "png") {
        const old = await sharp(payload).webp({ lossless: true, effort: 3 }).toBuffer();
        expect(data.length).toBeLessThan(old.length);
      }
    }
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
