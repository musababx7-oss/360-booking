// Public catalogue and the manager's settings. Prices, rules and hours are rows the manager edits.
import { createRoute, z } from "@hono/zod-openapi";
import { asc, eq, gte } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import { localDate } from "../lib/rules";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import {
  Holiday, HolidayDayParam, OpeningHours, Plan, PlanCreate, PlanUpdate, RefundTiersPut, Settings, SettingsCreate, SettingsUpdate, Space,
  RoomRules, SpaceCreate, SpaceUpdate,
} from "../validation/catalogue";
import { IdParam } from "../validation/common";

const manager = [requireRole("manager")];

// The columns each response shows. Anything not listed here (timestamps, future columns) never leaves the server.
const planColumns = {
  id: s.plans.id, name: s.plans.name, kind: s.plans.kind, price: s.plans.price, durationDays: s.plans.durationDays,
  internetMbps: s.plans.internetMbps, maxDevices: s.plans.maxDevices, printPagesQuota: s.plans.printPagesQuota,
  roomMinutesQuota: s.plans.roomMinutesQuota, includesLocker: s.plans.includesLocker, includesDesk: s.plans.includesDesk,
  deskAddonPrice: s.plans.deskAddonPrice, active: s.plans.active,
};
const spaceColumns = {
  id: s.spaces.id, kind: s.spaces.kind, name: s.spaces.name, capacity: s.spaces.capacity, slotMinutes: s.spaces.slotMinutes,
  minMinutes: s.spaces.minMinutes, maxMinutes: s.spaces.maxMinutes, dailyCapMinutes: s.spaces.dailyCapMinutes,
  hourlyPrice: s.spaces.hourlyPrice, status: s.spaces.status,
};
const settingsColumns = {
  releaseAfterMin: s.settings.releaseAfterMin, restoreWindowMin: s.settings.restoreWindowMin, payHoldMin: s.settings.payHoldMin,
  extraPagePrice: s.settings.extraPagePrice, extraRoomHourPrice: s.settings.extraRoomHourPrice, suspensionDays: s.settings.suspensionDays,
  releaseSeats: s.settings.releaseSeats, passUnlockMin: s.settings.passUnlockMin, checkinEarlyMin: s.settings.checkinEarlyMin,
  offlineMaxAgeMin: s.settings.offlineMaxAgeMin, strikeExpiryDays: s.settings.strikeExpiryDays, subPayHoldMin: s.settings.subPayHoldMin,
  assistantMembers: s.settings.assistantMembers, assistantReception: s.settings.assistantReception, assistantManager: s.settings.assistantManager,
  assistantDailyMember: s.settings.assistantDailyMember, assistantDailyStaff: s.settings.assistantDailyStaff,
};

export const catalogueRoutes = router()
  // ---------- public ----------
  .openapi(
    createRoute({ method: "get", path: "/plans", tags: ["Catalogue"], summary: "Active plans and prices",
      responses: { 200: json(z.array(Plan)) } }),
    async (c) => {
      const rows = await c.get("db").select(planColumns).from(s.plans).where(eq(s.plans.active, true)).orderBy(asc(s.plans.price));
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/spaces", tags: ["Catalogue"], summary: "Spaces open for booking",
      responses: { 200: json(z.array(Space)) } }),
    async (c) => {
      const rows = await c.get("db").select(spaceColumns).from(s.spaces).where(eq(s.spaces.status, "active")).orderBy(asc(s.spaces.kind), asc(s.spaces.name));
      return c.json(rows, 200);
    },
  )

  // ---------- current values for the admin forms (manager) ----------
  .openapi(
    createRoute({ method: "get", path: "/admin/spaces", tags: ["Admin"], summary: "All spaces, in every status",
      middleware: manager, responses: { 200: json(z.array(Space)), ...errors } }),
    async (c) => {
      const rows = await c.get("db").select(spaceColumns).from(s.spaces).orderBy(asc(s.spaces.kind), asc(s.spaces.name));
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/admin/opening-hours", tags: ["Admin"], summary: "The hours of all 7 weekdays (same shape as the PUT)",
      middleware: manager, responses: { 200: json(OpeningHours), ...errors } }),
    async (c) => {
      const rows = await c.get("db").select().from(s.openingHours);
      const hm = (t: string | null) => (t ? t.slice(0, 5) : null);
      const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
        const r = rows.find((x) => x.weekday === weekday);
        // A weekday with no row is closed (that is how openingWindow treats it).
        return r && !r.closed ? { weekday, closed: false, opensAt: hm(r.opensAt), closesAt: hm(r.closesAt) } : { weekday, closed: true, opensAt: null, closesAt: null };
      });
      return c.json(days, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/admin/holidays", tags: ["Admin"], summary: "Closed days from a date on (default today)",
      middleware: manager,
      request: { query: z.object({ from: z.iso.date().optional().openapi({ param: { name: "from", in: "query" } }) }) },
      responses: { 200: json(z.array(Holiday)), ...errors } }),
    async (c) => {
      const from = c.req.valid("query").from ?? localDate(c.get("now")());
      const rows = await c.get("db").select().from(s.holidays).where(gte(s.holidays.day, from)).orderBy(asc(s.holidays.day));
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/admin/refund-tiers", tags: ["Admin"], summary: "Refund tiers of seat and room bookings",
      middleware: manager, responses: { 200: json(z.array(RefundTiersPut)), ...errors } }),
    async (c) => {
      const rows = await c.get("db").select().from(s.refundTiers).orderBy(asc(s.refundTiers.minHoursBefore));
      return c.json((["seat", "room"] as const).map((bookingKind) => ({
        bookingKind,
        tiers: rows.filter((r) => r.bookingKind === bookingKind).map((r) => ({ minHoursBefore: r.minHoursBefore, refundPercent: r.refundPercent })),
      })), 200);
    },
  )

  // ---------- plans (manager) ----------
  .openapi(
    createRoute({ method: "get", path: "/admin/plans", tags: ["Admin"], summary: "All plans, including inactive",
      middleware: manager, responses: { 200: json(z.array(Plan)), ...errors } }),
    async (c) => {
      const rows = await c.get("db").select(planColumns).from(s.plans).orderBy(asc(s.plans.name));
      return c.json(rows, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/plans", tags: ["Admin"], summary: "Add a plan",
      middleware: manager, request: body(PlanCreate), responses: { 201: json(Plan, "Created"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const [row] = await withActor(c.get("db"), me.id, (tx) => tx.insert(s.plans).values(c.req.valid("json")).returning(planColumns));
      return c.json(row, 201);
    },
  )
  .openapi(
    createRoute({ method: "patch", path: "/admin/plans/{id}", tags: ["Admin"],
      summary: "Change a plan. Running subscriptions keep the price and quotas they were sold with.",
      middleware: manager, request: { params: IdParam, ...body(PlanUpdate) }, responses: { 200: json(Plan), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const row = await withActor(c.get("db"), me.id, async (tx) => {
        const [current] = await tx.select().from(s.plans).where(eq(s.plans.id, id)).for("update");
        if (!current) throw new ApiError(404, "not_found", "Plan not found.");
        const next = { ...current, ...patch };
        if (next.kind === "daily" && next.durationDays !== 1) throw new ApiError(422, "rule_violation", "A daily plan lasts 1 day.");
        if (next.includesDesk && next.deskAddonPrice !== null) {
          throw new ApiError(422, "rule_violation", "A plan that includes a desk has no desk add-on price.");
        }
        const [updated] = await tx.update(s.plans).set(patch).where(eq(s.plans.id, id)).returning(planColumns);
        return updated;
      });
      return c.json(row, 200);
    },
  )

  // ---------- spaces (manager) ----------
  .openapi(
    createRoute({ method: "post", path: "/admin/spaces", tags: ["Admin"], summary: "Add a seat, desk or room",
      middleware: manager, request: body(SpaceCreate), responses: { 201: json(Space, "Created"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const input = c.req.valid("json");
      const values = input.kind === "room" ? input : { kind: input.kind, name: input.name, capacity: 1 };
      const [row] = await withActor(c.get("db"), me.id, (tx) => tx.insert(s.spaces).values(values).returning(spaceColumns));
      return c.json(row, 201);
    },
  )
  .openapi(
    createRoute({ method: "patch", path: "/admin/spaces/{id}", tags: ["Admin"],
      summary: "Rename, close for maintenance, remove, or change room rules",
      middleware: manager, request: { params: IdParam, ...body(SpaceUpdate) }, responses: { 200: json(Space), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const row = await withActor(c.get("db"), me.id, async (tx) => {
        const [current] = await tx.select().from(s.spaces).where(eq(s.spaces.id, id)).for("update");
        if (!current) throw new ApiError(404, "not_found", "Space not found.");
        const roomKeys = ["slotMinutes", "minMinutes", "maxMinutes", "dailyCapMinutes", "hourlyPrice"] as const;
        if (current.kind !== "room" && (roomKeys.some((k) => patch[k] !== undefined) || (patch.capacity ?? 1) !== 1)) {
          throw new ApiError(422, "rule_violation", "Only rooms have capacity and booking rules.");
        }
        if (current.kind === "room") {
          // A patch may change one rule; it must still fit the rules it did not change.
          const merged = RoomRules.safeParse({ ...current, ...patch });
          if (!merged.success) {
            throw new ApiError(422, "validation_error", "The room rules do not fit together.",
              merged.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
          }
        }
        const [updated] = await tx.update(s.spaces).set(patch).where(eq(s.spaces.id, id)).returning(spaceColumns);
        return updated;
      });
      return c.json(row, 200);
    },
  )

  // ---------- settings (manager) ----------
  .openapi(
    createRoute({ method: "get", path: "/admin/settings", tags: ["Admin"], summary: "Release delay, restore window, overage prices",
      middleware: manager, responses: { 200: json(Settings), ...errors } }),
    async (c) => {
      const [row] = await c.get("db").select(settingsColumns).from(s.settings).limit(1);
      if (!row) throw new ApiError(404, "not_configured", "Settings have not been set yet.");
      return c.json(row, 200);
    },
  )
  .openapi(
    createRoute({ method: "patch", path: "/admin/settings", tags: ["Admin"], summary: "Change settings",
      middleware: manager, request: body(SettingsUpdate), responses: { 200: json(Settings), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const patch = c.req.valid("json");
      const row = await withActor(c.get("db"), me.id, async (tx) => {
        const [current] = await tx.select().from(s.settings).limit(1).for("update");
        if (current) {
          const [u] = await tx.update(s.settings).set(patch).where(eq(s.settings.id, true)).returning(settingsColumns);
          return u;
        }
        const full = SettingsCreate.safeParse(patch);
        if (!full.success) throw new ApiError(422, "validation_error", "First-time setup needs every setting.", full.error.issues);
        const [i] = await tx.insert(s.settings).values(full.data).returning(settingsColumns);
        return i;
      });
      return c.json(row, 200);
    },
  )
  .openapi(
    createRoute({ method: "put", path: "/admin/opening-hours", tags: ["Admin"], summary: "Set the hours of all 7 weekdays",
      middleware: manager, request: body(OpeningHours), responses: { 200: json(OpeningHours), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const days = c.req.valid("json");
      await withActor(c.get("db"), me.id, async (tx) => {
        for (const d of days) {
          const values = { weekday: d.weekday, closed: d.closed, opensAt: d.closed ? null : d.opensAt, closesAt: d.closed ? null : d.closesAt };
          await tx.insert(s.openingHours).values(values).onConflictDoUpdate({ target: s.openingHours.weekday, set: values });
        }
      });
      return c.json(days, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/holidays", tags: ["Admin"], summary: "Close the space on a date",
      middleware: manager, request: body(Holiday), responses: { 201: json(Holiday, "Created"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const h = c.req.valid("json");
      await withActor(c.get("db"), me.id, (tx) => tx.insert(s.holidays).values(h));
      return c.json(h, 201);
    },
  )
  .openapi(
    createRoute({ method: "delete", path: "/admin/holidays/{day}", tags: ["Admin"], summary: "Reopen a date",
      middleware: manager,
      request: { params: HolidayDayParam },
      responses: { 204: { description: "Removed" }, ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { day } = c.req.valid("param");
      const removed = await withActor(c.get("db"), me.id, (tx) => tx.delete(s.holidays).where(eq(s.holidays.day, day)).returning());
      if (!removed.length) throw new ApiError(404, "not_found", "No holiday on that date.");
      return c.body(null, 204);
    },
  )
  .openapi(
    createRoute({ method: "put", path: "/admin/refund-tiers", tags: ["Admin"],
      summary: "Replace the refund tiers of seat or room bookings",
      middleware: manager, request: body(RefundTiersPut), responses: { 200: json(RefundTiersPut), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const input = c.req.valid("json");
      await withActor(c.get("db"), me.id, async (tx) => {
        await tx.delete(s.refundTiers).where(eq(s.refundTiers.bookingKind, input.bookingKind));
        await tx.insert(s.refundTiers).values(input.tiers.map((t) => ({ bookingKind: input.bookingKind, ...t })));
      });
      return c.json(input, 200);
    },
  );
