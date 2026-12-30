import { z } from "zod";

export const plans = [
  { name: "Básico", slug: "basico", monthlyPrice: 7.99, annualPrice: 76.70 },
  { name: "Pro", slug: "pro", monthlyPrice: 9.99, annualPrice: 95.90 },
] as const;

export const CheckoutSchema = z.object({
  plan: z.enum(["basico", "pro"]),
  cycle: z.enum(["mensual", "anual"]),
}).strict();

export const BillingSchema = z.object({
  test: z.boolean(),
  available: z.array(z.string()),
  subscription: CheckoutSchema.extend({
    // Existing Premium subscriptions remain readable and cancellable.
    plan: CheckoutSchema.shape.plan.or(z.literal("premium")),
    status: z.enum(["creating", "pending", "paid", "expired", "canceled"]),
    paidUntil: z.string().nullable(),
    invoice: z.string().nullable(),
    url: z.url().nullable(),
    ending: z.boolean(),
  }).nullable(),
});
