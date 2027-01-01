import { access, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "kysely";
import { z } from "zod";
import type { DatabaseClient } from "./db/database.js";
import { composition } from "./guide-composition.js";

const prefix = "/api/guide-images/";
const lock = 71409261;

export function imageSources(content: unknown) {
  const sources = new Set<string>();
  JSON.stringify(content, (_, value) => {
    if (value?.type === "image" && typeof value.attrs?.src === "string") {
      const src = value.attrs.src;
      if (src.startsWith(prefix) && z.uuid().safeParse(src.slice(prefix.length)).success) sources.add(src);
    }
    return value;
  });
  return sources;
}

export async function retainImages(db: DatabaseClient, root: string | undefined, content: unknown) {
  if (!root) return true;
  const sources = imageSources(content);
  if (!sources.size) return true;
  await sql`select pg_advisory_xact_lock_shared(${lock})`.execute(db);
  for (const src of sources) {
    const dir = join(root, src.slice(prefix.length));
    try {
      await access(join(dir, "full.webp"));
      await access(join(dir, "meta.json"));
    } catch { return false; }
  }
  return true;
}

// Only run after commit. Never infer deletion from the age of an upload.
export async function deleteRemovedImages(db: DatabaseClient, root: string, before: unknown, after: unknown) {
  const removed = imageSources(before);
  for (const src of imageSources(after)) removed.delete(src);
  if (!removed.size) return;
  await db.transaction().execute(async tx => {
    await sql`select pg_advisory_xact_lock(${lock})`.execute(tx);
    const bases = new Map<string, string>();
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !z.uuid().safeParse(entry.name).success) continue;
      const raw = await readFile(join(root, entry.name, "composition.json"), "utf8")
        .catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
      if (raw) bases.set(prefix + entry.name, composition.parse(JSON.parse(raw)).base);
    }
    // A removed composition may itself be the last user of its base.
    const queue = [...removed];
    for (const src of queue) {
      if ([...bases.values()].includes(src)) continue;
      const { rows } = await sql<{ used: boolean }>`
        select exists(select from content_items where strpos(content::text, ${src}) > 0)
          or exists(select from learning_resource_revisions where strpos(payload_json::text, ${src}) > 0)
          or exists(select from learning_path_versions where strpos(definition_v2_json::text, ${src}) > 0)
          or exists(select from bank_items where image = ${src} or (question->'moreImages') ? ${src} or (question->'explanationImages') ? ${src})
          or exists(select from bank_revisions where image = ${src} or (question->'moreImages') ? ${src} or (question->'explanationImages') ? ${src})
          or exists(select from content_assets where strpos(storage_path, ${src}) > 0) as used
      `.execute(tx);
      if (rows[0]?.used !== false) continue;
      await rm(join(root, src.slice(prefix.length)), { recursive: true, force: true });
      const base = bases.get(src);
      if (base) {
        bases.delete(src);
        queue.push(base);
      }
    }
  });
}
