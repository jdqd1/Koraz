import type { FastifyInstance } from "fastify";
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { readEnvironment } from "../src/config.js";
import { createPostgresLearningProvider } from "../src/providers/postgres-learning.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

describe.runIf(process.env.KORAZ_TEST_DATABASE === "true")("VEX Pay with PostgreSQL", () => {
  const admin = randomUUID();
  const student = randomUUID();
  const course = randomUUID();
  let db: Awaited<ReturnType<typeof createGuidedV2Postgres>>;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    db = await createGuidedV2Postgres();
    await db.pool.query("insert into auth_users (id,name,email) values ($1,'Admin','admin@example.test')", [admin]);
    await db.pool.query("insert into user_roles (user_id,role) values ($1,'administrator')", [admin]);
    await db.pool.query("insert into courses (id,slug,title,created_by) values ($1,'test','Test',$2)", [course, admin]);
  }, 30000);

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await Promise.all(apps.splice(0).map(app => app.close()));
    await db.pool.query("truncate vex_orders, vex_events");
  });
  afterAll(async () => { await db?.close(); });

  it("grants the runtime order and event writes and keeps anonymous users out", async () => {
    const grants = await db.pool.query(`
      select has_table_privilege('cediah_runtime','vex_orders','INSERT') as create_order,
        has_table_privilege('cediah_runtime','vex_orders','UPDATE') as update_order,
        has_table_privilege('cediah_runtime','vex_events','INSERT') as log_event,
        has_table_privilege('cediah_runtime','vex_active_courses','SELECT') as read_courses,
        has_table_privilege('anon','vex_orders','SELECT,INSERT,UPDATE') as anonymous,
        has_table_privilege('authenticated','vex_events','INSERT') as direct_event`);
    expect(grants.rows[0]).toEqual({
      create_order: true, update_order: true, log_event: true, read_courses: true,
      anonymous: false, direct_event: false
    });
  });

  async function gateway(live = false) {
    vi.stubEnv("VEXPAY_ENABLED", "true");
    vi.stubEnv("VEXPAY_MODE", live ? "live" : "test");
    vi.stubEnv("VEXPAY_TEST_UI_ENABLED", String(!live));
    vi.stubEnv("VEXPAY_LIVE_CONFIRMED", String(live));
    vi.stubEnv("VEXPAY_COURSE_IDS", course);
    vi.stubEnv("VEXPAY_API_KEY", "fixture");
    vi.stubEnv("VEXPAY_WEBHOOK_SECRET", "fixture-secret");
    vi.stubEnv("VEXPAY_PRICE_CENTS", "700");
    vi.stubEnv("VEXPAY_PAUSE_NEW", "false");
    const app = await buildApp(readEnvironment({
      NODE_ENV: "test", DATABASE_URL: db.url, DATABASE_MIGRATIONS_ENABLED: "false"
    }), {
      identityProvider: {
        async getUser({cookie}) {
          if (cookie !== admin && cookie !== student) return null;
          return {id: cookie, email: "buyer@example.test"};
        },
        async revokeSessions() {}
      }
    });
    apps.push(app);
    const session = {
      id: "cs_" + randomUUID(), object: "checkout.session", livemode: live,
      amountUsd: "7.00", reference: "", methods: ["pago_movil"],
      status: "open", paymentId: null as string | null, url: "https://pay.vexpay.app/pay/example"
    };
    const receipt = {
      paymentId: randomUUID(), usdAmount: 7, vesAmount: 1000, status: "COMPLETED", method: "PAGO_MOVIL"
    };
    const paymentId = receipt.paymentId;
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const base = "https://api.vexpay.app/v1/";
      if (url === base + "checkout/sessions" && init.method === "POST") {
        session.reference = JSON.parse(String(init.body)).reference;
        return Response.json(session);
      }
      if (url === base + "checkout/sessions/" + session.id) return Response.json(session);
      if (url === base + "payments/" + paymentId) return Response.json(receipt);
      throw new Error("Unexpected gateway request");
    });
    vi.stubGlobal("fetch", fetchMock);
    function request(payload: object, cookie: string = admin) {
      return app.inject({method: "POST", url: "/v1/vexpay", headers: {cookie, "x-koraz-checkout": "1"}, payload});
    }
    const start = (cookie?: string) => request({action: "start", method: "pago_movil"}, cookie);
    function hook(event: string, options: {
      live?: boolean; id?: string; reference?: string; payment?: string; age?: number; invalid?: boolean
    } = {}) {
      const payload = JSON.stringify({event, data: {
        livemode: options.live ?? live, paymentId: options.payment ?? paymentId,
        checkoutSession: {reference: options.reference ?? session.reference}
      }});
      const t = Math.floor(Date.now() / 1000) - (options.age ?? 0);
      const sig = createHmac("sha256", options.invalid ? "wrong" : "fixture-secret")
        .update(t + "." + payload).digest("hex");
      return app.inject({method: "POST", url: "/v1/vexpay/webhook", payload, headers: {
        "content-type": "application/json", "vexpay-signature": "t=" + t + ",v1=" + sig,
        "vexpay-event-id": options.id ?? event
      }});
    }
    function pay() {
      session.status = "paid";
      session.paymentId = paymentId;
    }
    return {session, receipt, pay, fetchMock, start, request, hook};
  }

  it("restricts Test to admins and creates one server-priced checkout across concurrent starts", async () => {
    const g = await gateway();
    expect((await g.start("")).statusCode).toBe(403);
    expect((await g.start(student)).statusCode).toBe(403);
    expect((await g.request({action: "start", method: "pago_movil", cents: 1})).statusCode).toBe(400);
    const results = await Promise.all([g.start(), g.start(), g.start()]);
    expect(results.map(r => r.json().order.id)).toEqual(Array(3).fill(g.session.reference));
    expect(g.fetchMock).toHaveBeenCalledTimes(1);
    const init = g.fetchMock.mock.calls[0]![1];
    expect(init.headers).toMatchObject({"Idempotency-Key": "koraz-" + g.session.reference});
    expect(JSON.parse(String(init.body))).toMatchObject({amountUsd: 7, methods: ["pago_movil"]});
    expect((await db.pool.query("select state from vex_orders")).rows).toEqual([{state: "open"}]);
  });

  it("rejects bad, old, future and cross-mode signatures before checking the provider", async () => {
    const g = await gateway();
    await g.start();
    for (const options of [{invalid: true}, {age: 301}, {age: -310}]) {
      expect((await g.hook("payment.completed", options)).statusCode).toBe(401);
    }
    expect((await g.hook("payment.completed", {live: true})).statusCode).toBe(400);
    expect(g.fetchMock).toHaveBeenCalledTimes(1);
    expect((await db.pool.query("select * from vex_events")).rowCount).toBe(0);
  });

  it("retries inconsistent confirmations and deduplicates simultaneous sandbox deliveries without access", async () => {
    const g = await gateway();
    await g.start();
    const reference = g.session.reference;
    const complete = () => g.hook("payment.completed", {reference});
    expect((await complete()).statusCode).toBe(503);
    g.pay();
    for (const change of [{amountUsd: "6.99"}, {livemode: true}, {reference: randomUUID()}, {paymentId: randomUUID()}]) {
      const original = {...g.session};
      Object.assign(g.session, change);
      expect((await complete()).statusCode).toBe(503);
      Object.assign(g.session, original);
    }
    for (const change of [{usdAmount: 6.99}, {usdAmount: 8}, {vesAmount: 0},
      {status: "PENDING"}, {method: "C2P"}, {paymentId: randomUUID()}]) {
      const original = {...g.receipt};
      Object.assign(g.receipt, change);
      expect((await complete()).statusCode).toBe(503);
      Object.assign(g.receipt, original);
    }
    expect((await db.pool.query("select * from vex_events")).rowCount).toBe(0);
    expect((await db.pool.query("select state from vex_orders")).rows[0].state).toBe("open");
    const results = await Promise.all([complete(), complete()]);
    expect(results.map(r => r.statusCode)).toEqual([200, 200]);
    expect((await db.pool.query("select state,valid_until from vex_orders")).rows).toEqual([{state: "paid", valid_until: null}]);
    expect((await db.pool.query("select * from vex_events")).rowCount).toBe(1);
    expect((await db.pool.query("select * from vex_active_courses")).rowCount).toBe(0);
    expect((await g.hook("payment.reversed", {reference: randomUUID()})).statusCode).toBe(400);
    expect((await g.hook("payment.reversed")).statusCode).toBe(200);
    expect((await db.pool.query("select state from vex_orders")).rows[0].state).toBe("reversed");
  });

  it("requires evidence of the allowed bolívar difference for a rounded-up Pago Móvil", async () => {
    const g = await gateway();
    await g.start();
    g.pay();
    Object.assign(g.receipt, {requestedVesAmount: 700});
    for (const change of [
      {usdAmount: 7, vesAmount: 699.99},
      {usdAmount: 7, vesAmount: 1200.01},
      {usdAmount: 7.01, vesAmount: 700},
      {usdAmount: 12.01, vesAmount: 1201}
    ]) {
      Object.assign(g.receipt, change);
      expect((await g.hook("payment.completed")).statusCode).toBe(503);
    }
    Object.assign(g.receipt, {usdAmount: 12, vesAmount: 1200});
    expect((await g.hook("payment.completed")).statusCode).toBe(200);
    expect((await db.pool.query("select state,cents from vex_orders")).rows).toEqual([{state: "paid", cents: 700}]);
  });

  it("binds early reversals to the session payment and never resurrects reversed access", async () => {
    const g = await gateway(true);
    await g.start();
    g.pay();
    expect((await g.hook("payment.reversed", {payment: randomUUID()})).statusCode).toBe(503);
    const results = await Promise.all([g.hook("payment.reversed"), g.hook("payment.completed")]);
    expect(results.map(r => r.statusCode)).toEqual([200, 200]);
    expect((await g.hook("payment.completed", {id: "late"})).statusCode).toBe(200);
    expect((await db.pool.query("select state,valid_until from vex_orders")).rows).toEqual([{state: "reversed", valid_until: null}]);
    expect((await db.pool.query("select * from vex_active_courses")).rowCount).toBe(0);
  });

  it("isolates modes and buyers, recovers a missed confirmation and revokes a missed reversal by payment ID", async () => {
    const test = await gateway();
    await test.start();
    const g = await gateway(true);
    expect((await g.request({action: "status", id: test.session.reference})).statusCode).toBe(404);
    await g.start();
    const status = {action: "status", id: g.session.reference};
    expect((await g.request(status, student)).statusCode).toBe(404);
    expect((await g.hook("payment.completed", {live: false})).statusCode).toBe(400);
    g.pay();
    const refresh = async () => {
      await db.pool.query("update vex_orders set checked_at=null where live");
      return (await g.request(status)).json().order;
    };
    const paid = await refresh();
    expect(paid).toMatchObject({state: "paid", webhook: false});
    const learning = createPostgresLearningProvider(db.database);
    expect((await learning.getStudentDashboard(admin)).courses.map(c => c.id)).toEqual([course]);
    expect((await learning.getStudentDashboard(student)).courses).toEqual([]);
    expect((await g.hook("payment.completed")).statusCode).toBe(200);
    expect((await refresh()).until).toBe(paid.until);
    g.receipt.status = "REVERSED";
    expect(await refresh()).toMatchObject({state: "reversed", until: null});
    expect((await learning.getStudentDashboard(admin)).courses).toEqual([]);
  });

  it("keeps a failed attempt retryable and handles a definitive checkout rejection", async () => {
    const g = await gateway();
    await g.start();
    g.session.status = "failed";
    expect((await g.hook("payment.failed")).statusCode).toBe(200);
    expect((await g.start()).json().order).toMatchObject({state: "failed", id: g.session.reference});
    g.pay();
    expect((await g.hook("payment.completed")).statusCode).toBe(200);
    await db.pool.query("update vex_orders set created_at=now()-interval '1 minute'");
    g.fetchMock.mockResolvedValueOnce(new Response(null, {status: 403}));
    expect((await g.start()).json().order.state).toBe("rejected");
  });
});
