// Print pages (anyone may print: the plan's pages first, then cash or credit) and a plan's balance.
import { createRoute, z } from "@hono/zod-openapi";
import { and, eq, isNull, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { chargeCredit, creditBalance } from "../lib/payments";
import { body, errors, json, router } from "../lib/router";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Db, Tx } from "../types";
import { IdParam } from "../validation/common";

const Quota = z.object({ quota: z.number(), used: z.number(), left: z.number() });
const Balance = z.object({ printPages: Quota, roomMinutes: Quota, periodEndsAt: z.string() }).openapi("SubscriptionBalance");
const PrintInput = z.object({
  userId: z.string().min(1).max(64), subscriptionId: z.uuid().optional(), pages: z.int().min(1).max(1000),
  pay: z.enum(["cash", "credit"]).optional(), receiptNo: z.int().positive().optional(),
}).openapi("PrintInput");
const PrintResult = z.object({
  entries: z.array(z.object({ id: z.uuid(), quantity: z.number(), overage: z.boolean() })),
  overage: z.object({ pages: z.number(), amount: z.number(), paymentId: z.uuid().nullable() }).nullable(),
}).openapi("PrintResult");

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Units used from a plan's quota (reversed entries and paid overage do not count). */
async function used(q: Db | Tx, subscriptionId: string, kind: "print_pages" | "room_minutes") {
  const [r] = await q.select({ n: sql<number>`coalesce(sum(${s.usageEntries.quantity}), 0)::int` }).from(s.usageEntries).where(and(
    eq(s.usageEntries.subscriptionId, subscriptionId), eq(s.usageEntries.kind, kind), isNull(s.usageEntries.reversedAt), isNull(s.usageEntries.paymentId),
  ));
  return r.n;
}
const quota = (q: number, u: number) => ({ quota: q, used: u, left: Math.max(q - u, 0) });

export const usageRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/subscriptions/{id}/balance", tags: ["Usage"], summary: "Print pages and room minutes left on a plan",
      middleware: [requireRole()], request: { params: IdParam }, responses: { 200: json(Balance), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const db = c.get("db");
      const { id } = c.req.valid("param");
      const [sub] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.id, id));
      const staff = me.role === "reception" || me.role === "manager";
      if (!sub || (sub.userId !== me.id && !staff)) throw new ApiError(404, "not_found", "Subscription not found.");
      return c.json({
        printPages: quota(sub.printPagesQuota, await used(db, id, "print_pages")),
        roomMinutes: quota(sub.roomMinutesQuota, await used(db, id, "room_minutes")),
        periodEndsAt: sub.endsAt.toISOString(),
      }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/reception/usage/print", tags: ["Usage"], summary: "Record printed pages",
      middleware: [requireRole("reception")], request: body(PrintInput), responses: { 201: json(PrintResult), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const input = c.req.valid("json");
      const result = await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, input.userId)).for("update");
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        let within = 0;
        if (input.subscriptionId) {
          const [sub] = await tx.select().from(s.subscriptions)
            .where(and(eq(s.subscriptions.id, input.subscriptionId), eq(s.subscriptions.userId, input.userId))).for("update");
          if (!sub) throw new ApiError(404, "not_found", "Subscription not found.");
          if (sub.status !== "active" || now < sub.startsAt || now >= sub.endsAt) throw new ApiError(409, "subscription_inactive", "This plan is not active now.");
          within = Math.min(input.pages, Math.max(sub.printPagesQuota - (await used(tx, sub.id, "print_pages")), 0));
        }
        const extra = input.pages - within;
        const [settings] = await tx.select({ price: s.settings.extraPagePrice }).from(s.settings);
        const amount = round2(extra * Number(settings?.price ?? 0));

        let paymentId: string | null = null;
        if (amount > 0) {
          if (!input.pay) throw new ApiError(422, "overage_payment_required", "Pages beyond the plan must be paid.", { overagePages: extra, amount });
          if (input.pay === "cash") {
            if (!input.receiptNo) throw new ApiError(422, "receipt_required", "Enter the receipt number.");
            const [shift] = await tx.select().from(s.shifts).where(and(eq(s.shifts.staffId, me.id), isNull(s.shifts.closedAt))).for("share");
            if (!shift) throw new ApiError(422, "no_open_shift", "Open your shift before taking cash.");
            const [p] = await tx.insert(s.payments).values({
              kind: "charge", purpose: "print", userId: input.userId, subscriptionId: input.subscriptionId ?? null, amount, method: "cash",
              status: "paid", receiptNo: input.receiptNo, staffId: me.id, shiftId: shift.id, paidAt: now,
            }).returning({ id: s.payments.id });
            paymentId = p.id;
          } else {
            const balance = await creditBalance(tx, input.userId);
            if (balance < amount) throw new ApiError(422, "insufficient_credit", `The credit balance is ${balance} LYD.`, { balance, amount });
            paymentId = (await chargeCredit(tx, { userId: input.userId, amount, purpose: "print", subscriptionId: input.subscriptionId ?? null, actorId: me.id }, now)).id;
          }
        }

        const entries: { id: string; quantity: number; overage: boolean }[] = [];
        const write = async (quantity: number, overage: boolean) => {
          const [e] = await tx.insert(s.usageEntries).values({
            userId: input.userId, subscriptionId: input.subscriptionId ?? null, kind: "print_pages", quantity,
            paymentId: overage ? paymentId : null, enteredBy: me.id, occurredAt: now,
          }).returning({ id: s.usageEntries.id });
          entries.push({ id: e.id, quantity, overage });
        };
        if (within > 0) await write(within, false);
        if (extra > 0) await write(extra, true);
        return { entries, overage: extra > 0 && amount > 0 ? { pages: extra, amount, paymentId } : null };
      });
      return c.json(result, 201);
    },
  );
