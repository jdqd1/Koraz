import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import sharp from "sharp";
import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { expect, it } from "vitest";
import { guideImages, publishedImage } from "../src/guide-images.js";
import { ContentAssetUploadRequestSchema, RichTextDocumentSchema } from "@cediah/contracts";

it("converts only permitted images, protects drafts and serves published variants", async () => {
  const root = await mkdtemp(join(tmpdir(), "koraz-images-"));
  const app = Fastify();
  let published = false;
  try {
    await app.register(guideImages, {
      root,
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
    const drawing = { base: attrs.src, scene: { crop: null, objects: [] },
      image: "data:image/webp;base64," + image.rawPayload.toString("base64") };
    const post = { method: "POST" as const, url: "/v1/guide-images", headers: { authorization: "owner" }, payload: drawing };
    expect((await app.inject({ ...post, headers: { authorization: "other" } })).statusCode).toBe(403);
    expect((await app.inject({ ...post, payload: { ...drawing, scene: { crop: null, objects: [{ type: "Image" }] } } })).statusCode).toBe(422);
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
    expect(ContentAssetUploadRequestSchema.safeParse({
      fileName: "old.jpg", kind: "image", mimeType: "image/jpeg", fileSizeBytes: 10,
    }).success).toBe(false);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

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
