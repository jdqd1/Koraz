import { createHmac, timingSafeEqual } from "node:crypto";

export function authentic(body: Buffer, header: unknown, secret: string, now = Date.now()) {
  if (!secret || typeof header !== "string") return false;
  const fields = header.split(",").map(part => part.trim());
  const t = fields.find(part => /^t=\d{10}$/.test(part))?.slice(2);
  if (!t || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(t + ".").update(body).digest();
  return fields.some(part => /^v1=[a-f0-9]{64}$/i.test(part)
    && timingSafeEqual(expected, Buffer.from(part.slice(3), "hex")));
}

export type Order = {
  id: string; live: boolean; buyer: string; cents: number; method: string;
  session_id: string | null; payment_id: string | null; state: string;
  webhook_at: Date | null; valid_until: Date | null; course_ids: string[];
};

export function validateSession(order: Order, value: unknown) {
  const s = value as Record<string, unknown>;
  const amount = String(s?.amountUsd);
  const [whole, decimal = ""] = amount.split(".");
  if (s?.object !== "checkout.session" || s.reference !== order.id ||
      s.livemode !== order.live || typeof s.id !== "string" || !/^[\w-]{1,160}$/.test(s.id) ||
      (order.session_id && order.session_id !== s.id) ||
      !/^\d{1,6}(\.\d{1,2})?$/.test(amount) ||
      Number(whole) * 100 + Number(decimal.padEnd(2, "0")) !== order.cents ||
      s.amountCop != null || s.amountVes != null ||
      typeof s.status !== "string" || !["open","processing","failed","paid","expired","canceled"].includes(s.status) ||
      typeof s.url !== "string" || new URL(s.url).origin !== "https://pay.vexpay.app" ||
      (s.status === "paid" && (typeof s.paymentId !== "string" || !s.paymentId))) {
    throw new Error("Unexpected VEX Pay session");
  }
  return { id:s.id, status:s.status, url:s.url,
    payment:typeof s.paymentId === "string" ? s.paymentId : null };
}

export async function checkout(order: Order, key: string) {
  const back = "https://koraz.app/pagos?orden=" + order.id;
  const path = order.session_id ? "/" + encodeURIComponent(order.session_id) : "";
  const response = await fetch("https://api.vexpay.app/v1/checkout/sessions" + path, {
    redirect:"error", signal:AbortSignal.timeout(8000),
    method:path ? "GET" : "POST",
    headers: { "x-api-key":key, ...(path ? {} : {
      "Content-Type":"application/json", "Idempotency-Key":"koraz-" + order.id
    }) },
    body:path ? undefined : JSON.stringify({
      amountUsd:order.cents / 100, reference:order.id, methods:[order.method],
      description:"Koraz · 30 días", successUrl:back, cancelUrl:back,
      successButtonLabel:"Volver a Koraz", expiresInMinutes:30
    })
  });
  if (!response.ok) {
    if (!path && [400,401,403,422].includes(response.status)) return null;
    throw new Error("Checkout unavailable");
  }
  return validateSession(order, await response.json());
}
