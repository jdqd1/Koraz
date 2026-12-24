import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { authentic, checkout, paymentState, type Order } from "./vex-protocol.js";

const input = z.discriminatedUnion("action", [
  z.object({action:z.literal("status"), id:z.uuid().optional()}).strict(),
  z.object({action:z.literal("start"), method:z.enum(["pago_movil","c2p"])}).strict()
]);
const eventSchema = z.object({
  event:z.string(), data:z.object({
    livemode:z.boolean(), paymentId:z.string().min(1).optional(),
    checkoutSession:z.object({reference:z.string().nullish()}).nullish()
  })
});

export async function registerVex(app: FastifyInstance, pool: Pool,
  identify:(request:FastifyRequest, admin:boolean)=>Promise<string | null>) {
  const env = process.env;
  const live = env.VEXPAY_MODE === "live";
  const key = env.VEXPAY_API_KEY?.trim();
  const secret = env.VEXPAY_WEBHOOK_SECRET?.trim();
  const cents = Number(env.VEXPAY_PRICE_CENTS ?? (live ? 0 : 700));
  const courses = [...new Set((env.VEXPAY_COURSE_IDS ?? "").split(",").map(s=>s.trim()).filter(Boolean))];
  if (env.VEXPAY_ENABLED !== "true" || !key || !Number.isInteger(cents) || cents < 1 || cents > 10000000 ||
    (live ? (!secret || !courses.length || env.VEXPAY_LIVE_CONFIRMED !== "true" || env.VEXPAY_TEST_UI_ENABLED === "true")
          : (env.VEXPAY_MODE !== "test" || env.VEXPAY_TEST_UI_ENABLED !== "true"))) return;

  async function sync(order:Order, signingKey:string, event?:{id:string; kind:string; payment:string}) {
    const signal = AbortSignal.timeout(8000);
    const reverse = event?.kind === "payment.reversed";
    // A signed reversal for an already bound payment must work even during an API outage.
    const recheckPaid = !event && order.state === "paid";
    const session = recheckPaid || (reverse && order.payment_id) ? null : await checkout(order, signingKey, signal);
    const payment = session?.payment ?? order.payment_id;
    if (reverse && event.payment !== payment) throw new Error("Wrong reversal");
    if (event?.kind === "payment.completed" &&
        (session?.status !== "paid" || session.payment !== event.payment)) throw new Error("Unconfirmed");
    let nextState = session?.status ?? "rejected";
    if (reverse) nextState = "reversed";
    else if (recheckPaid || nextState === "paid") {
      if (!payment) throw new Error("Missing payment");
      nextState = await paymentState(order, payment, signingKey, signal);
    }
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[order.buyer]);
      const current = (await client.query<Order>("select * from vex_orders where id=$1 for update",[order.id])).rows[0]!;
      if (event) {
        const result = await client.query("insert into vex_events(event_id,order_id,kind) values($1,$2,$3) on conflict do nothing",
          [event.id,order.id,event.kind]);
        if (!result.rowCount) { await client.query("commit"); return {order:current}; }
      }
      if (current.session_id && session && session.id !== current.session_id) throw new Error("Wrong session");
      if (current.payment_id && (nextState === "paid" || nextState === "reversed") &&
          current.payment_id !== payment) throw new Error("Wrong payment");
      const state = nextState === "reversed" || current.state === "reversed" ? "reversed"
        : current.state === "paid" ? "paid" : nextState;
      const updated = (await client.query<Order>(`
        update vex_orders set state=$2, session_id=coalesce(session_id,$3),
          payment_id=case when $2 in ('paid','reversed') then coalesce(payment_id,$4) else null end,
          checked_at=now(), webhook_at=case when $5 then now() else webhook_at end,
          confirmed_at=case when $2='paid' then coalesce(confirmed_at,now()) else confirmed_at end,
          valid_until=case when $2='paid' and live then coalesce(valid_until,
            greatest(now(),(select max(valid_until) from vex_orders where buyer=$6 and live and state='paid'))
              + interval '30 days') else null end
        where id=$1 returning *`,[order.id,state,session?.id,payment,event?.kind === "payment.completed",order.buyer])).rows[0]!;
      await client.query("commit");
      return {order:updated,url:["open","failed"].includes(state) ? session?.url : undefined};
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally { client.release(); }
  }

  app.post("/v1/vexpay", {bodyLimit:1024}, async (request,reply)=>{
    reply.header("Cache-Control","no-store");
    if (request.headers["x-koraz-checkout"] !== "1") return reply.code(403).send({});
    const buyer = await identify(request,!live);
    if (!buyer) return reply.code(403).send({});
    const parsed = input.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({});
    const op = parsed.data;
    const config = {live,cents,webhookConfigured:!!secret};
    try {
      if (op.action === "start") {
        if (env.VEXPAY_PAUSE_NEW === "true") return reply.code(503).send({});
        if (live && (await pool.query("select id from courses where id::text=any($1::text[])",[courses])).rowCount !== courses.length)
          return reply.code(503).send({});
        await pool.query(`insert into vex_orders(id,buyer,live,cents,course_ids,method)
          select $1,$2,$3,$4,$5,$6 where not exists (
            select 1 from vex_orders where buyer=$2 and live=$3 and
            (created_at>now()-interval '10 seconds' or (live and state='paid' and valid_until>now())))
          on conflict do nothing`,[randomUUID(),buyer,live,cents,live ? courses : [],op.method]);
      }
      const id = op.action === "status" ? op.id : undefined;
      let order = (await pool.query<Order>(`select * from vex_orders where buyer=$1 and live=$2
        and ($3::uuid is null or id=$3) order by created_at desc limit 1`,[buyer,live,id])).rows[0];
      if (!order) return id ? reply.code(404).send({}) : config;
      let url:string|undefined;
      if (["creating","open","processing","failed","paid"].includes(order.state)) {
        const claim = await pool.query(`update vex_orders set checked_at=now() where id=$1 and state=$2
          and (checked_at is null or checked_at<now()-interval '4 seconds')`,[order.id, order.state]);
        if (claim.rowCount) {
          const result = await sync(order,key);
          order = result.order;
          url = result.url;
        }
      }
      return {...config,order:{id:order.id,state:order.state,method:order.method,cents:order.cents,
        webhook:!!order.webhook_at,until:order.valid_until,url}};
    } catch { return reply.code(503).send({error:"checkout_unavailable"}); }
  });

  await app.register(async scope=>{
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser("application/json",{parseAs:"buffer"},(_req,body,done)=>done(null,body));
    scope.post("/v1/vexpay/webhook",{bodyLimit:65536},async (request,reply)=>{
      const raw = request.body;
      const id = request.headers["vexpay-event-id"];
      if (!secret || !Buffer.isBuffer(raw) || !authentic(raw,request.headers["vexpay-signature"],secret))
        return reply.code(401).send({});
      if (typeof id !== "string" || !id || id.length>200) return reply.code(400).send({});
      try {
        const {event:kind,data} = eventSchema.parse(JSON.parse(raw.toString("utf8")));
        if (data.livemode !== live) return reply.code(400).send({});
        if (!["payment.completed","payment.reversed","payment.failed","payment.canceled"].includes(kind)) return {ok:true};
        if (!data.paymentId) return reply.code(400).send({});
        if ((await pool.query("select 1 from vex_events where event_id=$1",[id])).rowCount) return {ok:true};
        const ref = z.uuid().safeParse(data.checkoutSession?.reference);
        const order = (await pool.query<Order>(`select * from vex_orders where live=$1 and
          (payment_id=$2 or id=$3::uuid) order by payment_id nulls last limit 1`,
          [live,data.paymentId,ref.success ? ref.data : null])).rows[0];
        if (!order) return {ok:true};
        if (data.checkoutSession?.reference != null && data.checkoutSession.reference !== order.id)
          return reply.code(400).send({});
        if (!order.session_id) return reply.code(503).send({});
        await sync(order,key,{id,kind,payment:data.paymentId});
        return {ok:true};
      } catch { return reply.code(503).send({}); }
    });
  });
}
