import { deleteRemovedImages, retainImages } from "./guide-image-cleanup.js";
import { imageInventory } from "./guide-image-inventory.js";
import { composition, editedImage } from "./guide-composition.js";
import { sql } from "kysely";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import sharp from "sharp";
import { z } from "zod";

const limit = 8 * 1024 * 1024;
const formats = ["image/jpeg", "image/png", "image/webp"];
type Editor = { id: string; all: boolean };
type Options = {
  root?: string;
  database?: import("./db/database.js").DatabaseClient;
  references?: () => Promise<{ title: string; src: string }[]>;
  editor: (request: FastifyRequest) => Promise<Editor | null>;
  published: (src: string) => Promise<boolean>;
  subscriberImage?: (src: string, request: FastifyRequest) => Promise<boolean>;
};

export async function publishedImage(pool: Pool, src: string, freeOnly = false) {
  const result = await pool.query(
    `select 1 from content_items
     where kind = 'guide' and status = 'published' and catalog_visibility = 'catalog'
       ${freeOnly ? "and not requires_subscription" : ""}
       and jsonb_path_query_array(content, '$.document.** ? (@.type == "image").attrs.src') @> $1::jsonb
     limit 1`, [JSON.stringify([src])],
  );
  return !!result.rowCount;
}

async function convert(input: Buffer, type: string) {
  const image = sharp(input, { limitInputPixels: 16_000_000, failOn: "warning" });
  const meta = await image.metadata();
  if ("image/" + meta.format !== type || (meta.pages ?? 1) !== 1) throw new Error("invalid");
  const resized = image.clone().rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true });
  let full = await resized.clone().webp({ quality: 86, effort: 5, smartSubsample: true })
    .toBuffer({ resolveWithObject: true });
  // Prefer exact pixels for diagrams when the lossless encoding is competitive.
  if (meta.format === "png") {
    const exact = await resized.clone().webp({ lossless: true, effort: 3 }).toBuffer({ resolveWithObject: true });
    if (exact.data.length <= Math.min(limit, full.data.length * 1.1)) full = exact;
  }
  if (full.data.length > limit) throw new Error("too large");
  const small = full.info.width > 800
    ? await image.clone().rotate().resize(800).webp({ quality: 82, effort: 4, smartSubsample: true }).toBuffer()
    : null;
  return { full, small: small && small.length < full.data.length ? small : null };
}

export async function guideImages(app: FastifyInstance, options: Options) {
  const { root } = options;
  let processing = false;
  const owners = new WeakMap<FastifyRequest, string>();
  app.addContentTypeParser(formats, { parseAs: "buffer", bodyLimit: limit },
    (_request, body, done) => done(null, body));

  app.get("/v1/guide-images/library", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = await options.editor(request);
    if (!actor) return reply.code(403).send();
    if (!options.database || !root) return reply.code(503).send();
    const { rows } = await sql`with pictures as (
      select c.title, c.topic, cs.subject_id, i.src #>> '{}' as src
        from content_items c left join content_subjects cs on cs.content_item_id=c.id
        cross join lateral jsonb_path_query(c.content, '$.document.** ? (@.type == "image").attrs.src') i(src)
        where c.kind='guide' and c.status<>'archived' and (${actor.all} or c.author_user_id=${actor.id})
      union all
      select p.title, t.title, p.catalog_subject_id, i.src #>> '{}'
        from learning_paths p join content_items t on t.id=p.topic_content_id
        join learning_path_versions v on v.path_id=p.id
        cross join lateral jsonb_path_query(v.definition_v2_json, '$.activities[*].payload.**.src') i(src)
        where p.trashed_at is null and (${actor.all} or p.created_by=${actor.id})
    )
    select distinct p.src,p.title,coalesce(s.name,'Sin materia') as subject,
      coalesce(u.name,'Sin unidad') as unit,coalesce(nullif(p.topic,''),'Sin tema') as topic
    from pictures p left join subjects s on s.id=p.subject_id
    left join content_items t on t.kind='topic' and lower(t.title)=lower(p.topic)
    left join content_subjects cs on cs.content_item_id=t.id and cs.subject_id=s.id
    left join learning_catalog_units u on u.id=cs.catalog_unit_id
    where p.src like '/api/guide-images/%'
      union
      select img.src, 'Banco de preguntas', l.subject, coalesce(f.unit,'Sin unidad'), l.topic
        from bank_items b join bank_locations l on l.id=b.id
        left join bank_folders f on f.subject=l.subject and f.topic=l.topic
        cross join lateral (select b.image as src union all
          select jsonb_array_elements_text(b.question->'moreImages') union all
          select jsonb_array_elements_text(b.question->'explanationImages')) img
        where ${actor.all} and not b.archived and img.src like '/api/guide-images/%'
    order by subject,unit,topic,title`.execute(options.database);
    return rows;
  });

  let pending: ReturnType<typeof imageInventory> | undefined;
  app.get("/v1/guide-images/storage", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!(await options.editor(request))?.all) return reply.code(403).send();
    if (!root || !options.references) return reply.code(503).send();
    pending ??= options.references().then(refs => imageInventory(root, refs))
      .finally(() => { pending = undefined; });
    return pending;
  });

  async function canEdit(id: string, actor: Editor) {
    if (!root || !z.uuid().safeParse(id).success) return false;
    const metadata = await readFile(join(root, id, "meta.json"), "utf8").catch(() => null);
    return metadata && (actor.all || JSON.parse(metadata).owner === actor.id);
  }

  app.delete<{ Params: { id: string } }>("/v1/guide-images/:id", async (request, reply) => {
    const actor = await options.editor(request);
    const { id } = request.params;
    if (!root || !options.database || !actor || !await canEdit(id, actor)) return reply.code(404).send();
    await deleteRemovedImages(options.database, root, { type: "image", attrs: { src: "/api/guide-images/" + id } }, null);
    return reply.code(204).send();
  });

  app.get<{ Params: { id: string } }>("/v1/guide-images/:id/composition", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = await options.editor(request);
    const { id } = request.params;
    if (!root || !actor || !await canEdit(id, actor)) return reply.code(404).send();
    const meta = JSON.parse(await readFile(join(root, id, "meta.json"), "utf8"));
    if (!meta.editable) return { base: "/api/guide-images/" + id, scene: null };
    return composition.parse(JSON.parse(await readFile(join(root, id, "composition.json"), "utf8")));
  });

  app.post<{ Body: unknown }>("/v1/guide-images", {
    bodyLimit: 12 * 1024 ** 2,
    async onRequest(request, reply) {
      reply.header("Cache-Control", "no-store");
      if (![...formats, "application/json"].includes(request.headers["content-type"] ?? "")) return reply.code(415).send();
      const actor = await options.editor(request);
      if (!actor) return reply.code(403).send();
      owners.set(request, actor.id);
      if (!root) return reply.code(503).send();
    },
  }, async (request, reply) => {
    if (!root) return reply.code(503).send();
    if (processing) return reply.code(429).send();
    processing = true;
    try {
      const disk = await statfs(root);
      if (disk.bavail * disk.bsize < 2 * 1024 ** 3 || disk.bavail < disk.blocks * 0.1) {
        return reply.code(507).send();
      }
      let input = request.body;
      let type = request.headers["content-type"]!;
      let drawing: z.infer<typeof composition> | undefined;
      if (type === "application/json") {
        const parsed = editedImage.safeParse(input);
        if (!parsed.success) return reply.code(422).send();
        const { base, scene, image } = parsed.data;
        const actor = await options.editor(request);
        if (!actor || !await canEdit(base.split("/").pop()!, actor)) return reply.code(403).send();
        drawing = { base, scene };
        input = Buffer.from(image.slice("data:image/webp;base64,".length), "base64");
        type = "image/webp";
      }
      if (!Buffer.isBuffer(input) || input.length > limit) return reply.code(413).send();
      const output = await convert(input, type).catch(() => null);
      if (!output) return reply.code(422).send();
      const { full, small } = output;
      const id = randomUUID();
      const folder = join(root, id);
      const save = async () => {
        await mkdir(folder);
        try {
          await writeFile(join(folder, "full.webp"), full.data);
          if (small) await writeFile(join(folder, "small.webp"), small);
          if (drawing) await writeFile(join(folder, "composition.json"), JSON.stringify(drawing));
          await writeFile(join(folder, "meta.json"), JSON.stringify({ editable: !!drawing, owner: owners.get(request), small: !!small }));
        } catch (error) {
          await rm(folder, { recursive: true, force: true });
          throw error;
        }
        return true;
      };
      if (drawing && options.database) {
        const base = { type: "image", attrs: { src: drawing.base } };
        const saved = await options.database.transaction().execute(async tx =>
          await retainImages(tx, root, base) && await save());
        if (!saved) return reply.code(409).send();
      } else await save();
      return reply.code(201).send({ src: "/api/guide-images/" + id, width: full.info.width, height: full.info.height });
    } catch {
      request.log.error("Guide image storage unavailable");
      return reply.code(503).send();
    } finally {
      processing = false;
    }
  });

  app.get<{ Params: { id: string }; Querystring: { size?: string } }>("/v1/guide-images/:id", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { id } = request.params;
    if (!root || !z.uuid().safeParse(id).success) return reply.code(404).send();
    const folder = join(root, id);
    const metadata = await readFile(join(folder, "meta.json"), "utf8").catch(() => null);
    if (!metadata) return reply.code(404).send();
    const { owner, small } = JSON.parse(metadata) as { owner: string; small: boolean };
    const src = "/api/guide-images/" + id;
    if (await options.published(src)) {
      reply.header("Cache-Control", "public, max-age=60, must-revalidate");
    } else if (!await options.subscriberImage?.(src, request)) {
      const actor = await options.editor(request);
      if (!actor || (!actor.all && actor.id !== owner)) return reply.code(404).send();
    }
    const name = small && request.query.size === "small" ? "small.webp" : "full.webp";
    return reply.type("image/webp").send(createReadStream(join(folder, name)));
  });
}
