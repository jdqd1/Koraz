import { randomUUID } from "node:crypto";
import { it, expect, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.skipIf(process.env.KORAZ_TEST_DATABASE !== "true")("enforces paid access per account, environment and expiry in PostgreSQL", async () => {
  const db = await createGuidedV2Postgres();
  const student = randomUUID(), other = randomUUID();
  vi.stubEnv("VEXPAY_MODE", "test");
  vi.stubEnv("VEXPAY_TEST_EMAILS", "student@example.test");
  vi.stubEnv("VEXPAY_ENFORCE_ACCESS", "true");
  const app = await buildApp({ HOST: "127.0.0.1", PORT: 4000, NODE_ENV: "test", WEB_ORIGINS: "http://localhost:3000",
    webOrigins: new Set(), databaseUrl: db.url, migrationsEnabled: false, guidedLearningEnabled: true }, {
    identityProvider: {
      getUser: async request => ({ id: request.cookie === "student" ? student : other, email: "student@example.test" }),
      revokeSessions: async () => undefined,
    },
  });
  try {
    await db.pool.query("insert into auth_users(id,email,name) values($1,'student@example.test','Fixture')",[student]);
    await db.pool.query(`insert into content_items(kind,slug,title,summary,topic,content,author_user_id,status,published_at,published_by,requires_subscription)
      values('guide','paid','Anatomía','Resumen','Tema',$1,$2,'published',now(),$2,true)`,
      [{sections:[{heading:"Uno",body:"LECTURA PRIVADA"}]},student]);
    const read = (cookie = "student") => app.inject({url:"/v1/content/paid",headers:{cookie}});
    expect((await read()).statusCode).toBe(402);
    await db.pool.query(`insert into vexpay_subscriptions(id,user_id,live,plan,cycle,price_id,cents,subscription_id,paid_until)
      values($1,$2,true,'pro','mensual','price_1',899,'sub_1',now()+interval '1 day')`,[randomUUID(),student]);
    expect((await read()).statusCode).toBe(402);
    await db.pool.query("update vexpay_subscriptions set live=false");
    expect((await read()).body).toContain("LECTURA PRIVADA");
    expect((await read("other")).statusCode).toBe(402);
    await db.pool.query("update vexpay_subscriptions set paid_until=now()-interval '1 second'");
    expect((await read()).statusCode).toBe(402);
    await db.pool.query("update content_items set requires_subscription=false where slug='paid'");
    expect((await read()).statusCode).toBe(200);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
    await db.close();
  }
}, 60000);
