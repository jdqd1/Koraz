import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";
import { z } from "zod";

export async function imageReferences(pool: Pool) {
  const { rows } = await pool.query<{ title: string; src: string }>(`
    select distinct c.id, c.title, i.src #>> '{}' as src
    from content_items c cross join lateral
      jsonb_path_query(c.content, '$.document.** ? (@.type == "image").attrs.src') i(src)
    where c.kind = 'guide' and i.src #>> '{}' like '/api/guide-images/%'
    union all select id, 'Banco de preguntas', image from bank_items where image is not null
    union all select id, 'Banco de preguntas', jsonb_array_elements_text(question->'moreImages') from bank_items where image is not null
    union all select id, 'Banco de preguntas', jsonb_array_elements_text(question->'explanationImages') from bank_items
    union all select null::uuid, 'Historial de exámenes', image from bank_revisions where image is not null
    union all select null::uuid, 'Historial de exámenes', jsonb_array_elements_text(question->'moreImages') from bank_revisions where image is not null
    union all select null::uuid, 'Historial de exámenes', jsonb_array_elements_text(question->'explanationImages') from bank_revisions
  `);
  return rows;
}

export async function imageInventory(root: string, refs: { title: string; src: string }[]) {
  const uses = new Map<string, string[]>();
  for (const { title, src } of refs) uses.set(src, [...(uses.get(src) ?? []), title]);
  const bases = new Map<string, string[]>();
  const images = [];
  const hashes = new Map<string, string>();
  let incomplete = 0;
  for (const dir of await readdir(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || !z.uuid().safeParse(dir.name).success) continue;
    const path = join(root, dir.name);
    try {
      const files: Record<string, number> = {};
      for (const file of await readdir(path, { withFileTypes: true })) {
        if (file.isFile()) files[file.name] = (await stat(join(path, file.name))).size;
      }
      if (!files["full.webp"]) { incomplete++; continue; }
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(join(path, "full.webp"))) hash.update(chunk);
      const digest = hash.digest("hex");
      const src = "/api/guide-images/" + dir.name;
      const duplicateOf = hashes.get(digest) ?? null;
      if (!duplicateOf) hashes.set(digest, src);
      if (files["composition.json"]) {
        const { base } = JSON.parse(await readFile(join(path, "composition.json"), "utf8"));
        bases.set(base, [...(bases.get(base) ?? []), src]);
      }
      images.push({ src, guides: uses.get(src) ?? [], duplicateOf, full: files["full.webp"],
        small: files["small.webp"] ?? 0, bytes: Object.values(files).reduce((a, b) => a + b, 0) });
      uses.delete(src);
    } catch { incomplete++; }
  }
  return { images: images.sort((a, b) => b.bytes - a.bytes)
    .map(image => ({ ...image, derivatives: bases.get(image.src)?.length ?? 0 })), incomplete, missing: uses.size };
}
