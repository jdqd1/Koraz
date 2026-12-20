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
  editor: (request: FastifyRequest) => Promise<Editor | null>;
  published: (src: string) => Promise<boolean>;
};

export async function publishedImage(pool: Pool, src: string) {
  const result = await pool.query(
    `select 1 from content_items
     where kind = 'guide' and status = 'published' and catalog_visibility = 'catalog'
       and jsonb_path_query_array(content, '$.document.** ? (@.type == "image").attrs.src') @> $1::jsonb
     limit 1`, [JSON.stringify([src])],
  );
  return !!result.rowCount;
}

async function convert(input: Buffer, type: string) {
  const image = sharp(input, { limitInputPixels: 16_000_000, failOn: "warning" });
  const meta = await image.metadata();
  if ("image/" + meta.format !== type || (meta.pages ?? 1) !== 1) throw new Error("invalid");
  // Preserve fine lines in diagrams. Never enlarge or crop the source.
  const full = await image.rotate()
    .resize(2400, 2400, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 91, lossless: meta.format === "png", effort: 3 })
    .toBuffer({ resolveWithObject: true });
  if (full.data.length > limit) throw new Error("too large");
  const small = full.info.width > 800
    ? await sharp(full.data).resize(800).webp({ quality: 87, effort: 3 }).toBuffer()
    : null;
  return { full, small };
}

export async function guideImages(app: FastifyInstance, options: Options) {
  const { root } = options;
  let processing = false;
  const owners = new WeakMap<FastifyRequest, string>();
  app.addContentTypeParser(formats, { parseAs: "buffer", bodyLimit: limit },
    (_request, body, done) => done(null, body));

  app.post<{ Body: Buffer }>("/v1/guide-images", {
    bodyLimit: limit,
    async onRequest(request, reply) {
      reply.header("Cache-Control", "no-store");
      if (!formats.includes(request.headers["content-type"] ?? "")) return reply.code(415).send();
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
      const output = await convert(request.body, request.headers["content-type"]!).catch(() => null);
      if (!output) return reply.code(422).send();
      const { full, small } = output;
      const id = randomUUID();
      const folder = join(root, id);
      await mkdir(folder);
      try {
        await writeFile(join(folder, "full.webp"), full.data);
        if (small) await writeFile(join(folder, "small.webp"), small);
        await writeFile(join(folder, "meta.json"), JSON.stringify({ owner: owners.get(request), small: !!small }));
      } catch (error) {
        await rm(folder, { recursive: true, force: true });
        throw error;
      }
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
    if (await options.published("/api/guide-images/" + id)) {
      reply.header("Cache-Control", "public, max-age=60, must-revalidate");
    } else {
      const actor = await options.editor(request);
      if (!actor || (!actor.all && actor.id !== owner)) return reply.code(404).send();
    }
    const name = small && request.query.size === "small" ? "small.webp" : "full.webp";
    return reply.type("image/webp").send(createReadStream(join(folder, name)));
  });
}
