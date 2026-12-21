import Fastify from "fastify";
import { createHmac } from "node:crypto";
import { expect, it, vi } from "vitest";
import { registerVex } from "../src/vexpay.js";
import { createGuidedV2Postgres } from "./helpers/guided-v2-postgres.js";

it.runIf(process.env.KORAZ_TEST_DATABASE === "true")("reconciles signed sandbox payments exactly once without granting access",async()=>{
  const db=await createGuidedV2Postgres();
  const app=Fastify();
  try {
    vi.stubEnv("VEXPAY_ENABLED","true");
    vi.stubEnv("VEXPAY_MODE","test");
    vi.stubEnv("VEXPAY_TEST_UI_ENABLED","true");
    vi.stubEnv("VEXPAY_API_KEY","fixture");
    vi.stubEnv("VEXPAY_WEBHOOK_SECRET","fixture-secret");
    vi.stubEnv("VEXPAY_PRICE_CENTS","700");
    let reference="";
    let paid=false;
    vi.stubGlobal("fetch",async (_url:string, init:RequestInit)=>{
      if (init.method==="POST") reference=JSON.parse(String(init.body)).reference;
      return Response.json({object:"checkout.session",status:paid?"paid":"open",livemode:false,
        reference,id:"cs_example",amountUsd:"7.00",url:"https://pay.vexpay.app/pay/cs_example",paymentId:paid?"p1":null});
    });
    await registerVex(app,db.pool,(req,admin)=>Promise.resolve(admin && req.headers.cookie==="admin" ? "user1":null));
    const start=(cookie:string)=>app.inject({method:"POST",url:"/v1/vexpay",headers:{cookie,"x-koraz-checkout":"1"},
      payload:{action:"start",method:"pago_movil"}});
    expect((await start("student")).statusCode).toBe(403);
    expect((await start("admin")).json().order.state).toBe("open");
    expect((await start("admin")).json().order.id).toBe(reference);
    const hook=(event:string,live=false)=>{
      const payload=JSON.stringify({event,data:{livemode:live,checkoutSession:{reference},paymentId:"p1"}});
      const t=Math.floor(Date.now()/1000);
      const sig=createHmac("sha256","fixture-secret").update(t+"."+payload).digest("hex");
      return app.inject({method:"POST",url:"/v1/vexpay/webhook",payload,headers:{"content-type":"application/json",
        "vexpay-signature":"t="+t+",v1="+sig,"vexpay-event-id":event}});
    };
    expect((await hook("payment.completed",true)).statusCode).toBe(400);
    expect((await hook("payment.completed")).statusCode).toBe(503);
    paid=true;
    const results=await Promise.all([hook("payment.completed"),hook("payment.completed")]);
    expect(results.map(r=>r.statusCode)).toEqual([200,200]);
    expect((await db.pool.query("select state,valid_until from vex_orders")).rows).toEqual([{state:"paid",valid_until:null}]);
    expect((await db.pool.query("select * from vex_events")).rowCount).toBe(1);
    expect((await db.pool.query("select * from vex_active_courses")).rowCount).toBe(0);
    expect((await hook("payment.reversed")).statusCode).toBe(200);
    expect((await db.pool.query("select state from vex_orders")).rows[0].state).toBe("reversed");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await app.close();
    await db.close();
  }
});
