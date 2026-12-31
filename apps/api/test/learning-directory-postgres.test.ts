import { Pool } from "pg";
import { createPostgresDatabase } from "../src/db/database.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { changeDirectory, readDirectory } from "../src/learning-directory.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")("organizes topics without creating teaching units", async () => {
  const db = await createGuidedV2Postgres();
  const runtime = createPostgresDatabase(new Pool({connectionString: db.url, options: "-c role=cediah_runtime"}));
  try {
    const actor = randomUUID();
    await db.pool.query("insert into auth_users(id,email,name) values($1,'editor@example.test','Editor')", [actor]);
    const read = () => readDirectory(runtime, actor, true, true);
    const change = (input: Parameters<typeof changeDirectory>[2]) => changeDirectory(runtime, actor, input);
    const subjects = (await read()).subjects;
    const subjectId = subjects[0]!.id;
    const unitId = (await change({ action: "createUnit", subjectId, name: "Cabeza" }))!.id;
    expect(await change({ action: "createUnit", subjectId, name: "cabeza" })).toBeNull();
    expect(await change({ action: "create", subjectId: subjects[1]!.id, name: "Otro", unitId })).toBeNull();
    const topicId = (await change({ action: "create", subjectId, name: "Neurocráneo", unitId }))!.id;
    expect(await change({ action: "removeUnit", unitId })).toBeNull();
    expect(await change({ action: "renameUnit", unitId, name: "Cabeza y cuello" })).toEqual({ id: unitId });
    expect((await read()).topics).toContainEqual({ subjectId, id: topicId, title: "Neurocráneo", unitId });
    expect(await change({ action: "relocate", subjectId, topicId, destination: subjectId })).toEqual({ id: topicId });
    expect(await change({ action: "removeUnit", unitId })).toEqual({ id: unitId });
  } finally {
    await runtime.destroy();
    await db.close();
  }
}, 60000);
