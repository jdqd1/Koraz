import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { authentic, validateSession, type Order } from "../src/vex-protocol.js";

const order:Order = {id:"local",buyer:"student",live:false,cents:700,method:"pago_movil",
  session_id:"cs_1",state:"open",payment_id:null,webhook_at:null,valid_until:null,course_ids:[]};
const paid = {id:"cs_1",object:"checkout.session",status:"paid",methods:["pago_movil"],
  paymentId:"00000000-0000-4000-8000-000000000001",amountUsd:"7.00",
  reference:"local",livemode:false,url:"https://pay.vexpay.app/pay/cs_1"};
describe("VEX checkout",()=>{
  it("binds status to a particular order, amount and environment",()=>{
    expect(validateSession(order,paid).payment).toBe(paid.paymentId);
    for (const change of [{amountUsd:"7.001"},{amountUsd:"6"},{livemode:true},{id:"cs_2"},
      {amountUsd:[7]},{methods:["c2p"]},{methods:["pago_movil","vpos"]},{paymentId:"invalid"},
      {reference:"other"},{paymentId:null},{url:"https://pay.vexpay.app.example.org"},{amountCop:"5"}])
      expect(()=>validateSession(order,{...paid,...change})).toThrow();
  });
  it("checks the original bytes, timestamp and both rotation signatures",()=>{
    const body=Buffer.from('{"test": 1}');
    const now=1800000000000;
    const hash=createHmac("sha256","secret").update("1800000000.").update(body).digest("hex");
    const header="t=1800000000,v1="+"0".repeat(64)+",v1="+hash;
    expect(authentic(body,header,"secret",now)).toBe(true);
    expect(authentic(body,header,"secret",now+301000)).toBe(false);
    expect(authentic(body,header,"wrong",now)).toBe(false);
    expect(authentic(Buffer.from('{"test":1}'),header,"secret",now)).toBe(false);
  });
});
