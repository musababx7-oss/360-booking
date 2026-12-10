import { z } from "@hono/zod-openapi";
import { Money } from "./common";

const IsoDate = z.iso.date().openapi({ example: "2027-01-10" });
const Name = z.string().trim().min(1).max(80);
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM").openapi({ example: "09:00" });

// ---------- plans ----------
const planFields = {
  name: Name,
  kind: z.enum(["daily", "monthly"]),
  price: Money,
  durationDays: z.int().min(1).max(366),
  internetMbps: z.int().positive().nullable(),
  maxDevices: z.int().positive().nullable().openapi({ description: "null = unlimited" }),
  printPagesQuota: z.int().min(0),
  roomMinutesQuota: z.int().min(0),
  includesLocker: z.boolean(),
  includesDesk: z.boolean(),
  deskAddonPrice: Money.nullable().openapi({ description: "null = no desk add-on" }),
  active: z.boolean(),
};

export const PlanCreate = z
  .object({
    ...planFields,
    internetMbps: planFields.internetMbps.default(null),
    maxDevices: planFields.maxDevices.default(null),
    printPagesQuota: planFields.printPagesQuota.default(0),
    roomMinutesQuota: planFields.roomMinutesQuota.default(0),
    includesLocker: planFields.includesLocker.default(false),
    includesDesk: planFields.includesDesk.default(false),
    deskAddonPrice: planFields.deskAddonPrice.default(null),
    active: planFields.active.default(true),
  })
  .refine((p) => p.kind !== "daily" || p.durationDays === 1, {
    path: ["durationDays"],
    message: "A daily plan lasts 1 day",
  })
  .refine((p) => !(p.includesDesk && p.deskAddonPrice !== null), {
    path: ["deskAddonPrice"],
    message: "A plan that includes a desk has no desk add-on price",
  })
  .openapi("PlanCreate");

export const PlanUpdate = z.object(planFields).partial().omit({ kind: true })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Send at least one field")
  .openapi("PlanUpdate");

export const Plan = z.object({ id: z.uuid(), ...planFields }).openapi("Plan");

// ---------- spaces ----------
const roomRules = {
  capacity: z.int().min(1).max(500),
  slotMinutes: z.union([z.literal(30), z.literal(60)]),
  minMinutes: z.int().min(30).max(24 * 60),
  maxMinutes: z.int().min(30).max(24 * 60),
  dailyCapMinutes: z.int().min(30).max(24 * 60),
  hourlyPrice: Money,
};

const checkRoomRules = (r: Partial<Record<keyof typeof roomRules, number>>, ctx: z.RefinementCtx) => {
  const { slotMinutes: slot, minMinutes: min, maxMinutes: max, dailyCapMinutes: cap } = r;
  if (slot && min !== undefined && min % slot !== 0) ctx.addIssue({ code: "custom", path: ["minMinutes"], message: "Must be a multiple of the slot" });
  if (slot && max !== undefined && max % slot !== 0) ctx.addIssue({ code: "custom", path: ["maxMinutes"], message: "Must be a multiple of the slot" });
  if (min !== undefined && max !== undefined && max < min) ctx.addIssue({ code: "custom", path: ["maxMinutes"], message: "Must be at least minMinutes" });
  if (min !== undefined && cap !== undefined && cap < min) ctx.addIssue({ code: "custom", path: ["dailyCapMinutes"], message: "Must be at least minMinutes" });
};

/** A room's full rule set, checked again after a PATCH is merged with the saved row. */
export const RoomRules = z.object(roomRules).superRefine(checkRoomRules);

export const SpaceCreate = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("seat"), name: Name }),
    z.object({ kind: z.literal("desk"), name: Name }),
    z.object({ kind: z.literal("room"), name: Name, ...roomRules }).superRefine(checkRoomRules),
  ])
  .openapi("SpaceCreate");

export const SpaceUpdate = z
  .object({
    name: Name.optional(),
    status: z.enum(["active", "maintenance", "removed"]).optional(),
    capacity: roomRules.capacity.optional(),
    slotMinutes: roomRules.slotMinutes.optional(),
    minMinutes: roomRules.minMinutes.optional(),
    maxMinutes: roomRules.maxMinutes.optional(),
    dailyCapMinutes: roomRules.dailyCapMinutes.optional(),
    hourlyPrice: roomRules.hourlyPrice.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Send at least one field")
  .superRefine(checkRoomRules)
  .openapi("SpaceUpdate");

export const Space = z
  .object({
    id: z.uuid(),
    kind: z.enum(["seat", "desk", "room"]),
    name: z.string(),
    capacity: z.int(),
    slotMinutes: z.int().nullable(),
    minMinutes: z.int().nullable(),
    maxMinutes: z.int().nullable(),
    dailyCapMinutes: z.int().nullable(),
    hourlyPrice: z.number().nullable(),
    status: z.enum(["active", "maintenance", "removed"]),
  })
  .openapi("Space");

// ---------- settings, hours, refund tiers ----------
export const Settings = z
  .object({
    releaseAfterMin: z.int().min(1).max(24 * 60),
    restoreWindowMin: z.int().min(0).max(24 * 60),
    payHoldMin: z.int().min(1).max(24 * 60),
    extraPagePrice: Money,
    extraRoomHourPrice: Money,
    suspensionDays: z.int().min(1).max(365),
    releaseSeats: z.boolean().openapi({ description: "The no-show release also frees seat days" }),
    passUnlockMin: z.int().min(1).max(24 * 60).openapi({ description: "The QR keeps rotating this long after one passkey unlock" }),
    checkinEarlyMin: z.int().min(0).max(24 * 60).openapi({ description: "Room bookers and guests may check in this early" }),
    offlineMaxAgeMin: z.int().min(1).max(7 * 24 * 60).nullable().openapi({ description: "Oldest offline event accepted; null = same local day only" }),
    strikeExpiryDays: z.int().min(1).max(3650).nullable().openapi({ description: "Confirmed strikes older than this stop counting; null = never" }),
    subPayHoldMin: z.int().min(1).max(30 * 24 * 60).openapi({ description: "Time to pay for an unpaid subscription" }),
    assistantMembers: z.boolean().openapi({ description: "The Claude assistant is on for members" }),
    assistantReception: z.boolean().openapi({ description: "The Claude assistant is on for reception" }),
    assistantManager: z.boolean().openapi({ description: "The Claude assistant is on for the manager" }),
    assistantDailyMember: z.int().min(0).max(10000).openapi({ description: "Assistant messages one member may send a day (0 = none)" }),
    assistantDailyStaff: z.int().min(0).max(10000).openapi({ description: "Assistant messages one staff account may send a day (0 = none)" }),
  })
  .openapi("Settings");
/** First-time setup: the newer settings may be left out and take their database defaults. */
export const SettingsCreate = Settings.partial({
  releaseSeats: true, passUnlockMin: true, checkinEarlyMin: true, offlineMaxAgeMin: true, strikeExpiryDays: true, subPayHoldMin: true,
  assistantMembers: true, assistantReception: true, assistantManager: true, assistantDailyMember: true, assistantDailyStaff: true,
});
export const SettingsUpdate = Settings.partial().refine((v) => Object.values(v).some((x) => x !== undefined), "Send at least one field").openapi("SettingsUpdate");

export const OpeningHours = z
  .array(
    z
      .object({
        weekday: z.int().min(0).max(6).openapi({ description: "0 = Sunday … 6 = Saturday" }),
        closed: z.boolean(),
        opensAt: Time.nullable(),
        closesAt: Time.nullable(),
      })
      .refine((d) => d.closed || (d.opensAt !== null && d.closesAt !== null && d.opensAt < d.closesAt), {
        message: "An open day needs opensAt before closesAt",
      }),
  )
  .length(7)
  .refine((days) => new Set(days.map((d) => d.weekday)).size === 7, "Each weekday exactly once")
  .openapi("OpeningHours");

export const HolidayDayParam = z.object({ day: IsoDate.openapi({ param: { name: "day", in: "path" } }) });

export const Holiday = z.object({ day: IsoDate, reason: z.string().trim().min(1).max(120) }).openapi("Holiday");

export const RefundTiersPut = z
  .object({
    bookingKind: z.enum(["seat", "room"]),
    tiers: z
      .array(z.object({ minHoursBefore: z.int().min(0).max(24 * 60), refundPercent: z.int().min(0).max(100) }))
      .min(1)
      .max(10)
      .refine((t) => new Set(t.map((x) => x.minHoursBefore)).size === t.length, "Each hour value once")
      .refine((t) => t.some((x) => x.minHoursBefore === 0), "Include a tier for 0 hours (late cancellation)"),
  })
  .openapi("RefundTiersPut");
