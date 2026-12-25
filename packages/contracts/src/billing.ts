import { z } from "zod";

export const plans = [
  { name: "Básico", slug: "basico", monthlyPrice: 4.99, annualPrice: 47.9 },
  { name: "Pro", slug: "pro", monthlyPrice: 8.99, annualPrice: 86.3 },
  { name: "Premium", slug: "premium", monthlyPrice: 12.99, annualPrice: 124.7 },
] as const;

export const CheckoutSchema = z.object({
  plan: z.enum(["basico", "pro", "premium"]),
  cycle: z.enum(["mensual", "anual"]),
}).strict();

export const BillingSchema = z.object({
  test: z.boolean(),
  available: z.array(z.string()),
  subscription: CheckoutSchema.extend({
    status: z.enum(["creating", "pending", "paid", "expired", "canceled"]),
    paidUntil: z.string().nullable(),
    invoice: z.string().nullable(),
    url: z.url().nullable(),
    ending: z.boolean(),
  }).nullable(),
});
