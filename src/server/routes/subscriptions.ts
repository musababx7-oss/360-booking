// Buying a plan. The plan's price and quotas are copied into the subscription at purchase.
import { createRoute, z } from "@hono/zod-openapi";
import { and, asc, desc, eq, inArray, lte, notExists, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError, pgError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import { checkCanBook, expireUnpaid, localDate, openingWindow, TZ } from "../lib/rules";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import { Subscription, SubscriptionCreate } from "../validation/bookings";


// The columns a subscription response shows.
const subscriptionColumns = {
  id: s.subscriptions.id, userId: s.subscriptions.userId, planId: s.subscriptions.planId, startsAt: s.subscriptions.startsAt,
  endsAt: s.subscriptions.endsAt, status: s.subscriptions.status, pricePaid: s.subscriptions.pricePaid,
  printPagesQuota: s.subscriptions.printPagesQuota, roomMinutesQuota: s.subscriptions.roomMinutesQuota,
  deskSpaceId: s.subscriptions.deskSpaceId, lockerId: s.subscriptions.lockerId,
};

export const subscriptionRoutes = router()
  .openapi(
    createRoute({ method: "post", path: "/subscriptions", tags: ["Subscriptions"],
      summary: "Buy a daily or monthly plan. Paid online or in cash at reception.",
      middleware: [requireRole()], request: body(SubscriptionCreate), responses: { 201: json(Subscription, "Created"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const input = c.req.valid("json");
      const now = c.get("now")();
      const today = localDate(now);
      if (me.role === "manager") throw new ApiError(403, "forbidden", "The manager account cannot book or use the reception desk.");
      if (input.userId && input.userId !== me.id && me.role !== "reception") {
        throw new ApiError(403, "forbidden", "Only reception can sell a plan to someone else.");
      }
      const userId = input.userId ?? me.id;

      const { sub, planName } = await withActor(c.get("db"), me.id, async (tx) => {
        const [target] = await tx.select().from(s.user).where(eq(s.user.id, userId));
        if (!target) throw new ApiError(404, "not_found", "User not found.");
        checkCanBook(target, now);
        await expireUnpaid(tx, now);
        const [settings] = await tx.select().from(s.settings);
        if (!settings) throw new ApiError(422, "not_configured", "The manager has not set up the platform settings yet.");
        // Under 18 on the start date: needs guardian consent (dates compare as YYYY-MM-DD text).
        const adultFrom = target.dateOfBirth && `${Number(target.dateOfBirth.slice(0, 4)) + 18}${target.dateOfBirth.slice(4)}`;
        if (adultFrom && input.startDate < adultFrom && !target.guardianConsentAt) {
          throw new ApiError(422, "guardian_consent", "A subscriber under 18 needs guardian consent first.");
        }

        const [plan] = await tx.select().from(s.plans).where(and(eq(s.plans.id, input.planId), eq(s.plans.active, true)));
        if (!plan) throw new ApiError(404, "not_found", "Plan not found.");
        if (input.startDate < today) throw new ApiError(422, "past", "The start date has passed.");

        let startsAt: Date, endsAt: Date;
        if (plan.kind === "daily") {
          const win = await openingWindow(tx, input.startDate);
          startsAt = win.opensAt;
          endsAt = win.closesAt;
        } else {
          startsAt = new Date(`${input.startDate}T00:00:00${TZ}`);
          endsAt = new Date(startsAt.getTime() + plan.durationDays * 86_400_000);
        }

        let price = plan.price;
        if (input.deskSpaceId) {
          if (!plan.includesDesk && plan.deskAddonPrice === null) {
            throw new ApiError(422, "desk_not_offered", "This plan does not offer a fixed desk.");
          }
          if (!plan.includesDesk) price += plan.deskAddonPrice!;
          const [desk] = await tx.select({ id: s.spaces.id }).from(s.spaces)
            .where(and(eq(s.spaces.id, input.deskSpaceId), eq(s.spaces.kind, "desk"), eq(s.spaces.status, "active")));
          if (!desk) throw new ApiError(422, "desk_unavailable", "That desk does not exist or is not in service.");
        } else if (plan.includesDesk) {
          throw new ApiError(422, "desk_required", "Choose the desk that comes with this plan.");
        }

        const [contract] = await tx.select().from(s.contractVersions)
          .where(lte(s.contractVersions.effectiveFrom, today)).orderBy(desc(s.contractVersions.version)).limit(1);
        if (!contract) throw new ApiError(422, "no_contract", "The manager has not published a contract yet.");
        if (input.contractVersionId && input.contractVersionId !== contract.id) {
          throw new ApiError(409, "contract_changed", "The contract has changed; show the current one and ask again.", { currentVersionId: contract.id });
        }

        const [pending] = await tx.select({ id: s.subscriptions.id }).from(s.subscriptions)
          .where(and(eq(s.subscriptions.userId, userId), eq(s.subscriptions.status, "pending_payment")));
        if (pending) {
          throw new ApiError(409, "pending_exists", "Pay or let the unpaid subscription expire first.", { subscriptionId: pending.id });
        }

        // Lockers are handed out automatically; if none is free the subscription goes ahead and reception assigns one later.
        const lockerCandidates: (string | null)[] = [];
        if (plan.includesLocker) {
          const free = await tx.select({ id: s.lockers.id }).from(s.lockers)
            .where(and(eq(s.lockers.status, "active"), notExists(
              tx.select({ one: sql`1` }).from(s.subscriptions).where(and(
                sql`${s.subscriptions.lockerId} = ${s.lockers.id}`,
                inArray(s.subscriptions.status, ["pending_payment", "active", "frozen"]),
                sql`${s.subscriptions.startsAt} < ${endsAt}`, sql`${s.subscriptions.endsAt} > ${startsAt}`,
              )),
            )))
            .orderBy(asc(s.lockers.number)).limit(5);
          lockerCandidates.push(...free.map((l) => l.id));
        }
        lockerCandidates.push(null);

        for (const lockerId of lockerCandidates) {
          try {
            const [row] = await tx.transaction((sp) => sp.insert(s.subscriptions).values({
              userId, planId: plan.id, startsAt, endsAt, status: "pending_payment",
              payBy: new Date(now.getTime() + settings.subPayHoldMin * 60000),
              pricePaid: price, printPagesQuota: plan.printPagesQuota, roomMinutesQuota: plan.roomMinutesQuota,
              deskSpaceId: input.deskSpaceId ?? null, lockerId,
              contractVersionId: contract.id, contractAcceptedAt: now,
            }).returning(subscriptionColumns));
            return { sub: row, planName: plan.name };
          } catch (err) {
            // Two purchases at once: the database keeps one unpaid subscription per person.
            if (pgError(err)?.constraint === "subscriptions_one_pending_per_user") {
              throw new ApiError(409, "pending_exists", "Pay or let the unpaid subscription expire first.");
            }
            // A taken desk is final; a taken locker means try the next one.
            if (pgError(err)?.code !== "23P01" || pgError(err)?.constraint !== "subscriptions_locker_no_overlap") throw err;
          }
        }
        throw new ApiError(409, "conflict", "Could not create the subscription.");
      });

      return c.json({ ...sub, planName }, 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/me/subscriptions", tags: ["Subscriptions"], summary: "My subscriptions",
      middleware: [requireRole()], responses: { 200: json(z.array(Subscription)), ...errors } }),
    async (c) => {
      const rows = await c.get("db")
        .select({ ...subscriptionColumns, planName: s.plans.name })
        .from(s.subscriptions).innerJoin(s.plans, eq(s.plans.id, s.subscriptions.planId))
        .where(eq(s.subscriptions.userId, c.get("user")!.id)).orderBy(desc(s.subscriptions.startsAt));
      return c.json(rows, 200);
    },
  );
