import { expect, it } from "vitest";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")("historical layouts cannot block path removal", async () => {
  const db = await createGuidedV2Postgres();
  try {
    const { rows } = await db.pool.query(`select confdeltype from pg_constraint
      where conrelid='public.learning_map_entries'::regclass
        and confrelid='public.learning_paths'::regclass`);
    expect(rows).toEqual([{ confdeltype: "c" }]);
  } finally { await db.close(); }
}, 120_000);
