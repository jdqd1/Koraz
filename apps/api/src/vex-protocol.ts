import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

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

function toCents(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const amount = String(value);
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(amount)) return null;
  const [whole, decimal = ""] = amount.split(".");
  return Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
}

export function validateSession(order: Order, value: unknown) {
  const s = value as Record<string, unknown>;
  if (s?.object !== "checkout.session" || s.reference !== order.id ||
      s.livemode !== order.live || typeof s.id !== "string" || !/^[\w-]{1,160}$/.test(s.id) ||
      (order.session_id && order.session_id !== s.id) ||
      toCents(s.amountUsd) !== order.cents ||
      !Array.isArray(s.methods) || s.methods.length !== 1 || s.methods[0] !== order.method ||
      s.amountCop != null || s.amountVes != null ||
      typeof s.status !== "string" || !["open","processing","failed","paid","expired","canceled"].includes(s.status) ||
      typeof s.url !== "string" || !s.url.startsWith("https://pay.vexpay.app/") ||
      (s.status === "paid" && !z.uuid().safeParse(s.paymentId).success)) {
    throw new Error("Unexpected VEX Pay session");
  }
  return { id:s.id, status:s.status, url:s.url,
    payment:typeof s.paymentId === "string" ? s.paymentId : null };
}

// A checkout may have several attempts. Only reconcile the payment bound to
// this session, never the latest payment sharing an external reference.
export async function paymentState(order: Order, paymentId: string, key: string, signal: AbortSignal) {
  const response = await fetch("https://api.vexpay.app/v1/payments/" + z.uuid().parse(paymentId), {
    method: "GET", headers: { "x-api-key": key }, redirect: "error", signal
  });
  if (!response.ok) throw new Error("Payment unavailable");
  const receipt = await response.json();
  if (receipt?.paymentId !== paymentId ||
      (receipt.livemode !== undefined && receipt.livemode !== order.live)) {
    throw new Error("Wrong payment");
  }
  if (receipt.status === "REVERSED") return "reversed";
  const cents = toCents(receipt.usdAmount);
  const received = toCents(receipt.vesAmount);
  if (receipt.status !== "COMPLETED" || receipt.method !== order.method.toUpperCase() ||
      received === null || received <= 0 || cents === null || cents < order.cents) {
    throw new Error("Unconfirmed payment");
  }
  // A difference in bolívares can disappear when converted to whole USD cents.
  if (order.method === "pago_movil" && receipt.requestedVesAmount != null) {
    const requested = toCents(receipt.requestedVesAmount);
    if (requested === null || requested <= 0 || received < requested ||
        received - requested > 50_000 || (cents > order.cents && received === requested)) {
      throw new Error("Unexpected Pago Móvil amount");
    }
  } else if (cents !== order.cents) {
    throw new Error("Unexpected USD amount");
  }
  return "paid";
}

export async function checkout(order: Order, key: string, signal: AbortSignal) {
  const back = "https://koraz.app/pagos?orden=" + order.id;
  const path = order.session_id ? "/" + encodeURIComponent(order.session_id) : "";
  const response = await fetch("https://api.vexpay.app/v1/checkout/sessions" + path, {
    redirect:"error", signal,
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
