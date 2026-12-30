import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import Fastify from "fastify";
import type { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { registerBilling } from "../src/vexpay-subscriptions.js";
import { authentic as verified } from "../src/vex-protocol.js";

const secret = "fixture-only";
const sign = (raw: string, t = Math.floor(Date.now()/1000)) =>
  "t=" + t + ",v1=" + createHmac("sha256",secret).update(t + "." + raw).digest("hex");

it("checks the raw bytes, timestamp and rotating signatures", () => {
  const body = Buffer.from('{ "a":1}');
  expect(verified(body, sign(body.toString()), secret)).toBe(true);
  expect(verified(body, sign('{"a":1}'), secret)).toBe(false);
  expect(verified(body, sign(body.toString(), 1), secret)).toBe(false);
  expect(verified(body, sign("different") + "," + sign(body.toString()).split(",")[1], secret)).toBe(true);
});

it("reconciles only authenticated, fully paid invoices and isolates test accounts", async () => {
  const pg = new PGlite();
  const app = Fastify();
  await pg.exec(`create table content_items(id int,kind text,status text,catalog_visibility text,published_at timestamptz);
    insert into content_items select n,'guide','published','catalog', now() from generate_series(1,5) n;`);
  await pg.exec(await readFile("../../database/migrations/0042_vexpay.sql","utf8"));
  expect((await pg.query("select id from content_items where requires_subscription order by id")).rows).toEqual([{id:4},{id:5}]);
  const db = { query: async (sql: string, params: unknown[]) => {
    const result = await pg.query(sql,params);
    return { ...result, rowCount: result.rows.length };
  }} as unknown as Pool;
  const price = { id: "price_1", unitAmountUsd: "4.99", currency: "USD", livemode: false, active: true,
    recurring: { interval: "month", intervalCount: 1 } };
  const sub = { id: "sub_1", customer: "cus_1", livemode: false, price, status: "active", latestInvoice: "in_1", cancelAtPeriodEnd: false };
  const invoice = { id: "in_1", subscription: "sub_1", customer: "cus_1", status: "open", currency: "USD",
    amountDueUsd: "7.99", amountPaidUsd: "0.00", livemode: false, periodStart: new Date(Date.now()-1000).toISOString(),
    periodEnd: new Date(Date.now()+86400000).toISOString(), hostedInvoiceUrl: "https://pay.vexpay.app/pay/fixture" };
  const remote = vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === "/v1/subscriptions/sub_1" && init.method === "POST") sub.cancelAtPeriodEnd = true;
    if (init.method === "POST") expect(init.headers).toHaveProperty("Idempotency-Key");
    const responses: Record<string,unknown> = { "/v1/prices/price_1": price, "/v1/customers": { id: "cus_1", livemode: false },
      "/v1/subscriptions": sub, "/v1/subscriptions/sub_1": sub, "/v1/invoices": { items: [invoice] } };
    return Response.json(responses[path]);
  });
  vi.stubGlobal("fetch", remote);
  registerBilling(app, db, async req => req.headers.cookie ? { id: "user", email: req.headers.cookie } : null, {
    VEXPAY_API_KEY: "fixture", VEXPAY_MODE: "test", VEXPAY_BILLING_WEBHOOK_SECRET: secret,
    VEXPAY_TEST_EMAILS: "one@example.test", VEXPAY_PRICE_BASICO_MENSUAL: price.id,
  });
  const headers = { cookie: "one@example.test" };
  const url = "/v1/billing";
  const checkout = () => app.inject({ method: "POST", url, headers, payload: { plan: "basico", cycle: "mensual" } });
  const event = (id: string, sig = true) => {
    const payload = JSON.stringify({ event: "invoice.paid", data: invoice });
    return app.inject({ method: "POST", url: "/v1/webhooks/vexpay", payload,
      headers: { "content-type": "application/json", "vexpay-event-id": id, "vexpay-signature": sig ? sign(payload) : "bad" } });
  };
  try {
    expect((await app.inject({url})).statusCode).toBe(401);
    expect((await app.inject({url, headers:{cookie:"two@example.test"}})).statusCode).toBe(503);
    for (const plan of ["gratis", "premium"]) {
      expect((await app.inject({ method: "POST", url, headers, payload: { plan, cycle: "mensual" } })).statusCode).toBe(400);
    }
    expect((await checkout()).statusCode).toBe(502);
    price.unitAmountUsd = "7.99";
    price.livemode = true;
    expect((await checkout()).statusCode).toBe(502);
    price.livemode = false;
    expect((await checkout()).json().subscription).toMatchObject({status:"pending",url:invoice.hostedInvoiceUrl});
    await checkout();
    expect(remote.mock.calls.filter(([u]) => u.endsWith("/subscriptions"))).toHaveLength(1);
    invoice.status = "paid";
    expect((await event("invalid",false)).statusCode).toBe(401);
    expect((await event("partial")).statusCode).toBe(200);
    const paid = async () => (await pg.query("select 1 from vexpay_subscriptions where not live and not canceled and paid_until>now()")).rows.length;
    expect(await paid()).toBe(0);
    invoice.amountPaidUsd = "7.99";
    expect((await event("paid")).statusCode).toBe(200);
    expect(await paid()).toBe(1);
    const count = remote.mock.calls.length;
    await event("paid");
    expect(remote).toHaveBeenCalledTimes(count);
    await pg.exec("update vexpay_subscriptions set plan='premium'");
    expect((await app.inject({url,headers})).json().subscription.plan).toBe("premium");
    expect((await app.inject({url,headers,method:"POST",payload:{cancel:true}})).json().subscription.ending).toBe(true);
    sub.status = "canceled";
    await event("delayed");
    expect(await paid()).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    await app.close();
    await pg.close();
  }
}, 60000);
