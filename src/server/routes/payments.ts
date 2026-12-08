// Paying: from account credit, or online through DPay. The credit ledger and payouts.
import { randomUUID } from "node:crypto";
import { createRoute, z } from "@hono/zod-openapi";
import { and, eq, isNull } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import {
  applyPaid, chargeCredit, creditBalance, creditStatement, creditView, lockDue, paymentView, settleDpay, supersedePendingDpay,
} from "../lib/payments";
import { features } from "../lib/features";
import { expireUnpaid } from "../lib/rules";
import { body, errors, json, router } from "../lib/router";
import { withActor } from "../lib/tx";
import { requireRole, requireSignedInMaySuspended } from "../middleware/auth";
import type { SessionUser } from "../types";
import {
  CheckoutResult, CreditEntry, CreditStatement, PaymentIdParam, PaymentView, PayTarget, Payout, UserIdParam,
} from "../validation/payments";

// Paying for someone else is a desk job (reception); the manager may still look payments up.
const isStaff = (u: SessionUser) => u.role === "reception";

export const paymentRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/me/credit", tags: ["Payments"], summary: "My account credit and its history",
      middleware: [requireSignedInMaySuspended()], responses: { 200: json(CreditStatement), ...errors } }),
    async (c) => c.json(await creditStatement(c.get("db"), c.get("user")!.id), 200),
  )
  .openapi(
    createRoute({ method: "get", path: "/admin/users/{id}/credit", tags: ["Payments"], summary: "A person's account credit",
      middleware: [requireRole("reception", "manager")], request: { params: UserIdParam }, responses: { 200: json(CreditStatement), ...errors } }),
    async (c) => {
      const { id } = c.req.valid("param");
      const [u] = await c.get("db").select({ id: s.user.id }).from(s.user).where(eq(s.user.id, id));
      if (!u) throw new ApiError(404, "not_found", "User not found.");
      return c.json(await creditStatement(c.get("db"), id), 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/payments/credit", tags: ["Payments"],
      summary: "Pay a booking, a plan or an extension from account credit (the owner, even when suspended, or reception)",
      middleware: [requireSignedInMaySuspended()], request: body(PayTarget), responses: { 201: json(PaymentView, "Paid"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const target = c.req.valid("json");
      const id = await withActor(c.get("db"), me.id, async (tx) => {
        const due = await lockDue(tx, target, now);
        if (due.userId !== me.id && !isStaff(me)) throw new ApiError(404, "not_found", "Not found.");
        const p = await chargeCredit(tx, { ...due, actorId: me.id }, now);
        await supersedePendingDpay(tx, due, now);
        await applyPaid(tx, due, now);
        return p.id;
      });
      const [row] = await c.get("db").select(paymentView).from(s.payments).where(eq(s.payments.id, id));
      return c.json(row, 201);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/users/{id}/credit/payout", tags: ["Payments"],
      summary: "Pay credit out in cash (from my open shift) or by bank transfer",
      middleware: [requireRole("manager")], request: { params: UserIdParam, ...body(Payout) }, responses: { 201: json(CreditEntry, "Paid out"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const input = c.req.valid("json");
      const entry = await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, id)).for("update");
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        if (input.method === "bank" && !input.reference) {
          throw new ApiError(422, "reference_required", "A bank payout needs the transfer reference.");
        }
        const balance = await creditBalance(tx, id);
        if (balance < input.amount) {
          throw new ApiError(422, "insufficient_credit", `The credit balance is ${balance} LYD.`, { balance, due: input.amount });
        }
        let shiftId: string | null = null;
        if (input.method === "cash") {
          const [shift] = await tx.select().from(s.shifts).where(and(eq(s.shifts.staffId, me.id), isNull(s.shifts.closedAt))).for("share");
          if (!shift) throw new ApiError(422, "no_open_shift", "Open your shift before paying out cash.");
          shiftId = shift.id;
        }
        const [row] = await tx.insert(s.creditEntries).values({
          userId: id, amount: -input.amount, reason: "payout", payoutMethod: input.method, shiftId,
          reference: input.reference ?? null, createdBy: me.id,
        }).returning(creditView);
        return row;
      });
      return c.json(entry, 201);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/payments/dpay/checkout", tags: ["Payments"],
      summary: "Open (or reopen) a DPay checkout for a booking, a plan or an extension (the owner, even when suspended, or reception)",
      middleware: [requireSignedInMaySuspended()], request: body(PayTarget),
      responses: { 200: json(CheckoutResult, "The checkout already open"), 201: json(CheckoutResult, "Opened"), ...errors } }),
    async (c) => {
      const f = features(c);
      const me = c.get("user")!;
      const now = c.get("now")();
      const target = c.req.valid("json");
      const out = await withActor(c.get("db"), me.id, async (tx) => {
        await expireUnpaid(tx, now);
        const purpose = target.bookingId ? "booking" : target.subscriptionId ? "subscription" : "extension";
        const targetCol = target.bookingId ? eq(s.payments.bookingId, target.bookingId)
          : target.subscriptionId ? eq(s.payments.subscriptionId, target.subscriptionId) : eq(s.payments.extensionId, target.extensionId!);
        // A checkout already open: reuse it while DPay still waits for it; otherwise settle it first (R12).
        const [open] = await tx.select().from(s.payments)
          .where(and(eq(s.payments.method, "dpay"), eq(s.payments.status, "pending"), eq(s.payments.purpose, purpose), targetCol));
        if (open) {
          if (open.userId !== me.id && !isStaff(me)) throw new ApiError(404, "not_found", "Not found.");
          const session = await f.dpay.getSession(open.dpaySessionId!);
          if (session.status === "pending") {
            return { status: 200 as const, paymentId: open.id, checkoutUrl: open.dpayCheckoutUrl!, amount: open.amount };
          }
          await settleDpay(tx, f.dpay, open.id, now);
        }
        const due = await lockDue(tx, target, now);
        if (due.userId !== me.id && !isStaff(me)) throw new ApiError(404, "not_found", "Not found.");
        if (due.purpose === "booking" && due.paymentMethod !== "online") {
          throw new ApiError(422, "not_online_booking", "This booking was not set to be paid online.");
        }
        const paymentId = randomUUID();
        const session = await f.dpay.createSession({
          amount: due.amount, reference: paymentId, description: `360 Space ${due.purpose}`,
          returnUrl: `${f.publicUrl}/pay/return?payment=${paymentId}`, callbackUrl: `${f.publicUrl}/api/v1/payments/dpay/webhook`,
        });
        await tx.insert(s.payments).values({
          id: paymentId, kind: "charge", purpose: due.purpose, userId: due.userId, bookingId: due.bookingId,
          subscriptionId: due.subscriptionId, extensionId: due.extensionId, amount: due.amount, method: "dpay", status: "pending",
          dpaySessionId: session.sessionId, dpayCheckoutUrl: session.checkoutUrl,
        });
        return { status: 201 as const, paymentId, checkoutUrl: session.checkoutUrl, amount: due.amount };
      });
      const { status, ...result } = out;
      return c.json(result, status);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/payments/{id}", tags: ["Payments"], summary: "A payment's status (the owner, even when suspended, or reception)",
      middleware: [requireSignedInMaySuspended()], request: { params: PaymentIdParam }, responses: { 200: json(PaymentView), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const db = c.get("db");
      const [p] = await db.select().from(s.payments).where(eq(s.payments.id, id));
      if (!p || (p.userId !== me.id && !isStaff(me) && me.role !== "manager")) throw new ApiError(404, "not_found", "Payment not found.");
      // A webhook may have been lost: ask DPay before answering (R12).
      const f = c.get("features");
      if (f && p.method === "dpay" && p.status === "pending") {
        await withActor(db, me.id, (tx) => settleDpay(tx, f.dpay, id, c.get("now")()));
      }
      const [row] = await db.select(paymentView).from(s.payments).where(eq(s.payments.id, id));
      return c.json(row, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/payments/dpay/webhook", tags: ["Payments"],
      summary: "DPay calls this when a session changes. Signed; the session is always re-read from DPay before anything changes",
      responses: { 200: json(z.object({ ok: z.literal(true) })), 401: errors[401] } }),
    async (c) => {
      const f = features(c);
      const raw = await c.req.text();
      if (!f.dpay.verifyWebhook(raw, c.req.raw.headers)) throw new ApiError(401, "invalid_signature", "The webhook signature is not valid.");
      let sessionId: unknown;
      try { sessionId = (JSON.parse(raw) as { sessionId?: unknown }).sessionId; } catch { sessionId = undefined; }
      if (typeof sessionId === "string") {
        const db = c.get("db");
        const [p] = await db.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.dpaySessionId, sessionId));
        if (p) await withActor(db, null, (tx) => settleDpay(tx, f.dpay, p.id, c.get("now")()));
      }
      return c.json({ ok: true as const }, 200);
    },
  )
;
