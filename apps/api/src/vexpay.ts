import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { BillingSchema, CheckoutSchema, plans, type ProviderUser } from "@cediah/contracts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";

type Order = {
  id: string; plan: string; cycle: string; price_id: string; cents: number;
  customer_id: string | null; subscription_id: string | null; created_at: Date;
};
const resource = z.object({ id: z.string().regex(/^[\w-]+$/), livemode: z.boolean() });
const price = resource.extend({
  unitAmountUsd: z.string(), currency: z.literal("USD"), active: z.boolean(),
  recurring: z.object({ interval: z.string(), intervalCount: z.number() }),
});
const subscription = resource.extend({
  price, customer: z.string(), status: z.enum(["active","past_due","canceled","trialing"]),
  latestInvoice: z.string().nullable(), cancelAtPeriodEnd: z.boolean(),
});
const invoice = resource.extend({
  number: z.string().optional(), customer: z.string(), subscription: z.string().nullable(), status: z.string(),
  currency: z.string(), amountPaidUsd: z.string(), amountDueUsd: z.string(),
  periodStart: z.string(), periodEnd: z.string(), hostedInvoiceUrl: z.string().nullable(),
});
const cents = (amount: string) => Math.round(Number(amount) * 100);

export function verified(body: Buffer, header: unknown, secret: string) {
  if (typeof header !== "string" || !secret) return false;
  const parts = header.split(",").map(p => p.trim());
  const time = parts.find(p => p.startsWith("t="))?.slice(2);
  if (!time || !/^\d+$/.test(time) || Math.abs(Date.now()/1000 - Number(time)) > 300) return false;
  const expected = createHmac("sha256", secret).update(time + ".").update(body).digest();
  return parts.some(p => /^v1=[a-f\d]{64}$/i.test(p) && timingSafeEqual(expected, Buffer.from(p.slice(3), "hex")));
}

export function registerBilling(app: FastifyInstance, db: Pool | undefined,
  identify: (req: FastifyRequest) => Promise<ProviderUser | null>, env = process.env) {
  const { VEXPAY_API_KEY: key, VEXPAY_MODE: mode, VEXPAY_WEBHOOK_SECRET: secret } = env;
  const live = mode === "live";
  const enabled = db && key && secret && (live || mode === "test");
  const offers = plans.flatMap(p => (["mensual","anual"] as const).map(cycle => ({
    plan: p.slug, cycle, cents: Math.round(100 * (cycle === "anual" ? p.annualPrice : p.monthlyPrice)),
    price: env["VEXPAY_PRICE_" + (p.slug + "_" + cycle).toUpperCase()],
  }))).filter(o => o.price && /^price_[\w-]+$/.test(o.price));

  async function api(path: string, body?: object, token?: string): Promise<unknown> {
    const res = await fetch("https://api.vexpay.app/v1/" + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "x-api-key": key!, ...(body && { "Content-Type": "application/json", "Idempotency-Key": token! }) },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error("VexPay HTTP " + res.status);
    return res.json();
  }

  // Always reconcile from the provider. A delayed event cannot grant an extra period.
  async function sync(row: Order) {
    const started = new Date();
    const sub = subscription.parse(await api("subscriptions/" + row.subscription_id));
    if (sub.id !== row.subscription_id || sub.customer !== row.customer_id || sub.livemode !== live ||
        sub.price.id !== row.price_id || cents(sub.price.unitAmountUsd) !== row.cents) throw new Error("Subscription mismatch");
    const { items } = z.object({ items: z.array(invoice) }).parse(await api("invoices?subscription=" + sub.id));
    const invoices = items.filter(i => i.subscription === sub.id && i.customer === sub.customer &&
      i.livemode === live && i.currency === "USD" && cents(i.amountDueUsd) === row.cents);
    const latest = invoices.find(i => i.id === sub.latestInvoice);
    if (sub.latestInvoice && !latest) throw new Error("Invoice mismatch");
    const paid = invoices.filter(i => i.status === "paid" && cents(i.amountPaidUsd) === row.cents &&
      Date.parse(i.periodStart) <= Date.now() && Date.parse(i.periodEnd) > Date.now())
      .sort((a,b) => Date.parse(b.periodEnd) - Date.parse(a.periodEnd))[0];
    const canceled = sub.status === "canceled";
    const payable = latest && ["open","uncollectible"].includes(latest.status);
    const url = payable && latest.hostedInvoiceUrl && new URL(latest.hostedInvoiceUrl).origin === "https://pay.vexpay.app"
      ? latest.hostedInvoiceUrl : null;
    await db!.query(`update vexpay_subscriptions set invoice_id=$2, paid_until=$3, ending=$4,
      canceled=$5, refreshed_at=$6 where id=$1 and (refreshed_at is null or refreshed_at <= $6)`,
      [row.id, latest?.id, paid?.periodEnd, sub.cancelAtPeriodEnd, canceled, started]);
    return { plan: row.plan, cycle: row.cycle, status: canceled ? "canceled" : paid ? "paid" : payable ? "pending" : "expired",
      invoice: latest?.number ?? latest?.id ?? null, paidUntil: paid?.periodEnd ?? null, ending: sub.cancelAtPeriodEnd, url: canceled ? null : url };
  }

  async function create(row: Order, user: ProviderUser) {
    // VEX Pay stores idempotency keys for 24 hours. Never blindly retry beyond that window.
    if (Date.now() - row.created_at.getTime() > 23 * 3600000) throw new Error("Requires reconciliation");
    if (!row.customer_id) {
      const customer = resource.parse(await api("customers", { email: user.email, metadata: { order: row.id } }, "customer-" + row.id));
      if (customer.livemode !== live) throw new Error("Customer mode mismatch");
      row.customer_id = customer.id;
      await db!.query("update vexpay_subscriptions set customer_id=$2 where id=$1", [row.id, customer.id]);
    }
    const sub = resource.parse(await api("subscriptions", {
      price: row.price_id, customer: row.customer_id, collectionMethod: "send_invoice", metadata: { order: row.id },
    }, "subscription-" + row.id));
    if (sub.livemode !== live) throw new Error("Mode mismatch");
    await db!.query("update vexpay_subscriptions set subscription_id=$2 where id=$1", [row.id, sub.id]);
    row.subscription_id = sub.id;
  }

  app.route({ method: ["GET","POST"], url: "/v1/billing", handler: async (req, reply) => {
    reply.header("Cache-Control","private, no-store");
    const user = await identify(req);
    if (!user) return reply.code(401).send();
    if (!enabled || (!live && !env.VEXPAY_TEST_EMAILS?.toLowerCase().split(",").map(s => s.trim()).includes(user.email.toLowerCase())))
      return reply.code(503).send({ error: "billing_disabled" });
    const post = req.method === "POST";
    const cancel = post && z.object({ cancel: z.literal(true) }).strict().safeParse(req.body).success;
    const choice = CheckoutSchema.safeParse(req.body);
    if (post && !cancel && !choice.success) return reply.code(400).send();
    try {
      const current = async () => (await db.query<Order>(
        "select * from vexpay_subscriptions where user_id=$1 and live=$2 and not canceled", [user.id, live])).rows[0];
      let row = await current();
      if (post && choice.success) {
        const { plan, cycle } = choice.data;
        const offer = offers.find(o => o.plan === plan && o.cycle === cycle);
        if (!offer) return reply.code(400).send();
        if (!row) {
          const p = price.parse(await api("prices/" + offer.price));
          if (!p.active || p.id !== offer.price || p.livemode !== live || cents(p.unitAmountUsd) !== offer.cents ||
            p.recurring.intervalCount !== 1 || p.recurring.interval !== (cycle === "mensual" ? "month" : "year"))
            throw new Error("Check configured price");
          await db.query(`insert into vexpay_subscriptions(id,user_id,live,plan,cycle,price_id,cents)
            values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,
            [randomUUID(),user.id,live,plan,cycle,p.id,offer.cents]);
          row = await current();
        }
        if (!row || row.plan !== plan || row.cycle !== cycle) return reply.code(409).send();
        if (!row.subscription_id) await create(row,user);
      }
      if (cancel) {
        if (!row?.subscription_id) return reply.code(409).send();
        await api("subscriptions/" + row.subscription_id, { cancelAtPeriodEnd: true }, "end-" + row.id);
      }
      const state = !row ? null : row.subscription_id ? await sync(row) :
        { plan: row.plan, cycle: row.cycle, status: "creating", paidUntil: null, invoice: null, url: null, ending: false };
      return BillingSchema.parse({ test: !live, available: offers.map(o => o.plan + "_" + o.cycle), subscription: state });
    } catch (error) {
      req.log.warn({ reason: error instanceof Error && error.message.startsWith("VexPay HTTP") ? error.message : "sync" }, "Billing unavailable");
      return reply.code(502).send({ error: "billing_unavailable" });
    }
  }});

  app.register(async hook => {
    hook.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    hook.post("/v1/webhooks/vexpay", async (req, reply) => {
      if (!enabled) return reply.code(503).send();
      const raw = req.body;
      const id = req.headers["vexpay-event-id"];
      if (!Buffer.isBuffer(raw) || typeof id !== "string" || !id || !verified(raw,req.headers["vexpay-signature"],secret))
        return reply.code(401).send();
      const parsed = z.object({ event: z.string(), data: z.unknown() }).safeParse(JSON.parse(raw.toString()));
      if (!parsed.success) return reply.code(400).send();
      const { event, data } = parsed.data;
      if (event === "notification.test") return { received: true };
      const info = resource.extend({ subscription: z.string().nullish() }).safeParse(data);
      if (!info.success || info.data.livemode !== live) return reply.code(400).send();
      const sub = event.startsWith("invoice.") ? info.data.subscription : event.startsWith("customer.subscription.") ? info.data.id : null;
      if (!sub || (await db.query("select 1 from vexpay_events where event_id=$1",[id])).rowCount) return { received: true };
      const row = (await db.query<Order>("select * from vexpay_subscriptions where subscription_id=$1 and live=$2",[sub,live])).rows[0];
      if (row) {
        try { await sync(row); } catch { return reply.code(503).send(); }
        await db.query("insert into vexpay_events(event_id) values($1) on conflict do nothing",[id]);
      }
      return { received: true };
    });
  });
}
