import { z } from "@hono/zod-openapi";
import { Money } from "./common";

export const PayTarget = z
  .object({ bookingId: z.uuid().optional(), subscriptionId: z.uuid().optional(), extensionId: z.uuid().optional() })
  .refine((t) => [t.bookingId, t.subscriptionId, t.extensionId].filter(Boolean).length === 1, "Send exactly one of bookingId, subscriptionId, extensionId")
  .openapi("PayTarget");

export const PaymentView = z
  .object({
    id: z.uuid(),
    purpose: z.enum(["booking", "subscription", "extension", "print"]),
    method: z.enum(["dpay", "cash", "credit"]),
    status: z.enum(["pending", "paid", "failed", "refunded"]),
    amount: z.number(),
    amountCharged: z.number().nullable(),
    bookingId: z.uuid().nullable(),
    subscriptionId: z.uuid().nullable(),
    extensionId: z.uuid().nullable(),
    paidAt: z.date().nullable(),
  })
  .openapi("PaymentView");

export const CreditEntry = z
  .object({
    id: z.uuid(),
    amount: z.number(),
    reason: z.enum(["refund", "late_payment", "payment", "payout"]),
    bookingId: z.uuid().nullable(),
    subscriptionId: z.uuid().nullable(),
    paymentId: z.uuid().nullable(),
    payoutMethod: z.enum(["cash", "bank"]).nullable(),
    reference: z.string().nullable(),
    createdBy: z.string().nullable(),
    createdAt: z.date(),
  })
  .openapi("CreditEntry");

export const CreditStatement = z.object({ balance: z.number(), entries: z.array(CreditEntry) }).openapi("CreditStatement");

export const Payout = z
  .object({
    amount: Money.refine((v) => v > 0, "Must be above 0"),
    method: z.enum(["cash", "bank"]),
    reference: z.string().trim().min(1).max(120).optional().openapi({ description: "Bank transfer reference; required for bank" }),
  })
  .openapi("Payout");

export const PaymentIdParam = z.object({ id: z.uuid().openapi({ param: { name: "id", in: "path" } }) });

export const UserIdParam = z.object({ id: z.string().min(1).max(64).openapi({ param: { name: "id", in: "path" } }) });

export const CheckoutResult = z
  .object({ paymentId: z.uuid(), checkoutUrl: z.string(), amount: z.number() })
  .openapi("DpayCheckout");
