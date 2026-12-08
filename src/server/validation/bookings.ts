import { z } from "@hono/zod-openapi";
import { Money } from "./common";

const IsoDate = z.iso.date().openapi({ example: "2027-01-10" });
const IsoDateTime = z.iso.datetime({ offset: true }).openapi({ example: "2027-01-10T10:00:00+02:00" });

const forUser = z.string().min(1).max(64).optional().openapi({ description: "Staff only: book for this user (walk-in)" });

export const BookingCreate = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("seat"),
      date: IsoDate,
      subscriptionId: z.uuid(),
      userId: forUser,
    }),
    z.object({
      kind: z.literal("room"),
      spaceId: z.uuid(),
      startsAt: IsoDateTime,
      endsAt: IsoDateTime,
      attendees: z.int().min(1).max(500),
      paymentMethod: z.enum(["online", "cash", "included"]),
      subscriptionId: z.uuid().optional(),
      userId: forUser,
    }),
  ])
  .superRefine((b, ctx) => {
    if (b.kind !== "room") return;
    if (new Date(b.endsAt) <= new Date(b.startsAt)) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Must be after startsAt" });
    }
    if (b.paymentMethod === "included" && !b.subscriptionId) {
      ctx.addIssue({ code: "custom", path: ["subscriptionId"], message: "Needed when the room is paid from the plan balance" });
    }
  })
  .openapi("BookingCreate");

export const BookingPatch = z
  .discriminatedUnion("action", [
    z.object({
      action: z.literal("cancel"),
      reason: z.string().trim().min(1).max(500).optional().openapi({ description: "Required when reception or the manager cancels" }),
    }),
    z.object({
      action: z.literal("extend"),
      endsAt: IsoDateTime,
      amount: Money.optional().openapi({ description: "Cash bookings: the exact price of the added time, taken now" }),
      receiptNo: z.int().positive().optional().openapi({ description: "Cash bookings: the receipt number for that amount" }),
    }),
    z.object({ action: z.literal("restore") }),
  ])
  .openapi("BookingPatch");

export const Booking = z
  .object({
    id: z.uuid(),
    kind: z.enum(["seat", "desk", "room"]),
    spaceId: z.uuid(),
    spaceName: z.string(),
    userId: z.string(),
    subscriptionId: z.uuid().nullable(),
    startsAt: z.date(),
    endsAt: z.date(),
    attendees: z.int().nullable(),
    status: z.enum(["pending_payment", "confirmed", "checked_in", "completed", "released", "cancelled"]),
    paymentMethod: z.enum(["online", "cash", "included"]),
    source: z.enum(["online", "walk_in"]),
    payBy: z.date().nullable(),
    amountDue: z.number(),
    amountPaid: z.number(),
  })
  .openapi("Booking");

export const BookingResult = z
  .object({
    booking: Booking,
    refundDue: z.number().optional(),
    creditAdded: z.number().optional().openapi({ description: "The refund, added to the account credit" }),
    extension: z
      .object({ id: z.uuid(), price: z.number(), payBy: z.date(), status: z.enum(["pending_payment", "paid", "expired"]) })
      .optional()
      .openapi({ description: "Online extend: the added time, to be paid separately before payBy" }),
  })
  .openapi("BookingResult");

export const Extension = z
  .object({
    id: z.uuid(), oldEndsAt: z.date(), newEndsAt: z.date(), minutes: z.number(), price: z.number(),
    status: z.enum(["pending_payment", "paid", "expired"]), payBy: z.date(), paidAt: z.date().nullable(),
  })
  .openapi("Extension");

export const AvailabilityQuery = z.object({
  date: IsoDate.openapi({ param: { name: "date", in: "query" } }),
  kind: z.enum(["seat", "room"]).openapi({ param: { name: "kind", in: "query" } }),
});

export const Availability = z
  .object({
    date: z.string(),
    opensAt: z.date(),
    closesAt: z.date(),
    seats: z.object({ total: z.int(), free: z.int() }).optional(),
    rooms: z
      .array(
        z.object({
          spaceId: z.uuid(),
          name: z.string(),
          capacity: z.int(),
          slotMinutes: z.int(),
          hourlyPrice: z.number(),
          busy: z.array(z.object({ startsAt: z.date(), endsAt: z.date() })),
        }),
      )
      .optional(),
  })
  .openapi("Availability");

// ---------- subscriptions ----------
export const SubscriptionCreate = z
  .object({
    planId: z.uuid(),
    startDate: IsoDate.openapi({ description: "Activation date; a monthly plan runs 30 days from it" }),
    userId: forUser,
    deskSpaceId: z.uuid().optional(),
    acceptContract: z.literal(true).openapi({ description: "The subscriber accepts the current contract" }),
    contractVersionId: z.uuid().optional().openapi({ description: "The contract version shown to the subscriber; refused if it is no longer current" }),
  })
  .openapi("SubscriptionCreate");

export const Subscription = z
  .object({
    id: z.uuid(),
    userId: z.string(),
    planId: z.uuid(),
    planName: z.string(),
    startsAt: z.date(),
    endsAt: z.date(),
    status: z.enum(["pending_payment", "active", "frozen", "expired", "cancelled"]),
    pricePaid: z.number(),
    printPagesQuota: z.int(),
    roomMinutesQuota: z.int(),
    deskSpaceId: z.uuid().nullable(),
    lockerId: z.uuid().nullable(),
  })
  .openapi("Subscription");

// ---------- cash and shifts ----------
export const CashPayment = z
  .object({
    bookingId: z.uuid().optional(),
    subscriptionId: z.uuid().optional(),
    amount: Money.refine((v) => v > 0, "Must be above 0"),
    receiptNo: z.int().positive(),
  })
  .refine((p) => (p.bookingId ? 1 : 0) + (p.subscriptionId ? 1 : 0) === 1, "Send bookingId or subscriptionId, not both")
  .openapi("CashPayment");

export const Payment = z
  .object({
    id: z.uuid(),
    amount: z.number(),
    method: z.enum(["dpay", "cash", "credit"]),
    status: z.enum(["pending", "paid", "failed", "refunded"]),
    receiptNo: z.int().nullable(),
    bookingId: z.uuid().nullable(),
    subscriptionId: z.uuid().nullable(),
  })
  .openapi("Payment");

export const ShiftClose = z.object({ countedCash: Money }).openapi("ShiftClose");
export const Shift = z
  .object({
    id: z.uuid(),
    staffId: z.string(),
    openedAt: z.date(),
    closedAt: z.date().nullable(),
    expectedCash: z.number().nullable(),
    countedCash: z.number().nullable(),
    difference: z.number().nullable(),
  })
  .openapi("Shift");
