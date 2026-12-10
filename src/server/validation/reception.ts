import { z } from "@hono/zod-openapi";

export const TodayItem = z
  .object({
    bookingId: z.uuid(),
    kind: z.enum(["seat", "desk", "room"]),
    spaceName: z.string(),
    startsAt: z.date(),
    endsAt: z.date(),
    status: z.enum(["pending_payment", "confirmed", "checked_in", "completed", "released", "cancelled"]),
    paymentMethod: z.enum(["online", "cash", "included"]),
    amountDue: z.number().openapi({ description: "price − paid: the exact amount POST /payments/cash accepts" }),
    user: z.object({
      id: z.string(),
      name: z.string(),
      photoKey: z.string().nullable(),
    }),
  })
  .openapi("TodayItem");

export const NowInside = z
  .object({
    inside: z.int(),
    capacity: z.int().openapi({ description: "Active seats and desks" }),
    people: z.array(
      z.object({
        visitId: z.uuid(),
        accessEventId: z.uuid().nullable().openapi({ description: "The check-in that opened the visit (to report account sharing on it)" }),
        userId: z.string(),
        name: z.string(),
        photoKey: z.string().nullable(),
        checkinAt: z.date(),
      }),
    ),
  })
  .openapi("NowInside");

export const CheckoutResult = z.object({ visitId: z.uuid(), checkoutAt: z.date() }).openapi("CheckoutResult");

export const Me = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    phoneNumber: z.string().nullable(),
    role: z.enum(["subscriber", "guest", "reception", "manager"]),
    status: z.enum(["active", "suspended"]),
    otpChannel: z.enum(["whatsapp", "sms"]),
  })
  .openapi("Me");

import { Shift } from "./bookings";
export const CurrentShift = z.object({ shift: Shift.nullable(), cashTotal: z.number() }).openapi("CurrentShift");

export const ReceptionUser = z.object({
  user: z.object({
    id: z.string(), name: z.string(), email: z.string(), phoneNumber: z.string().nullable(),
    photoKey: z.string().nullable(), status: z.enum(["active", "suspended"]), hasActiveDevice: z.boolean(),
  }),
  photoKeys: z.array(z.string()).openapi({ description: "Every photo the member sent, newest first" }),
  subscriptions: z.array(z.object({
    id: z.uuid(), planName: z.string(), startsAt: z.date(), endsAt: z.date(), status: z.string(), amountDue: z.number(), payBy: z.date().nullable(),
  })),
  bookings: z.array(z.object({
    id: z.uuid(), kind: z.string(), spaceName: z.string(), startsAt: z.date(), endsAt: z.date(), status: z.string(), paymentMethod: z.string(), amountDue: z.number(),
  })),
  credit: z.number(),
  insideVisitId: z.uuid().nullable(),
}).openapi("ReceptionUser");

export const AdminSummary = z.object({
  date: z.string(), revenueToday: z.number(), cashToday: z.number(), onlineToday: z.number(), bookingsToday: z.int(),
  insideNow: z.int(), capacity: z.int(), pendingReview: z.int(), pendingStrikes: z.int(),
}).openapi("AdminSummary");
