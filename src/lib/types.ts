// Shapes the API returns (see /api/v1/openapi.json). Dates arrive as ISO strings.

export type Me = {
  id: string; name: string; email: string; phoneNumber: string | null;
  role: "subscriber" | "guest" | "reception" | "manager"; status: "active" | "suspended";
  otpChannel: "whatsapp" | "sms"; nationalIdLast4: string | null;
};

export type Plan = {
  id: string; name: string; kind: "daily" | "monthly"; price: number; durationDays: number;
  internetMbps: number | null; maxDevices: number | null; printPagesQuota: number; roomMinutesQuota: number;
  includesLocker: boolean; includesDesk: boolean; deskAddonPrice: number | null; active: boolean;
};

export type Space = {
  id: string; kind: "seat" | "desk" | "room"; name: string; capacity: number; slotMinutes: number | null;
  minMinutes: number | null; maxMinutes: number | null; dailyCapMinutes: number | null; hourlyPrice: number | null;
  status: "active" | "maintenance" | "removed";
};

export type Subscription = {
  id: string; planId: string; planName: string; startsAt: string; endsAt: string;
  status: "pending_payment" | "active" | "frozen" | "expired" | "cancelled";
  pricePaid: number; printPagesQuota: number; roomMinutesQuota: number; deskSpaceId: string | null; lockerId: string | null;
};

export type Booking = {
  id: string; kind: "seat" | "desk" | "room"; spaceId: string; spaceName: string; subscriptionId: string | null;
  startsAt: string; endsAt: string; attendees: number | null;
  status: "pending_payment" | "confirmed" | "checked_in" | "completed" | "released" | "cancelled";
  paymentMethod: "online" | "cash" | "included"; source: "online" | "walk_in"; payBy: string | null;
  amountDue: number; amountPaid: number;
};

export type Availability = {
  date: string; opensAt: string; closesAt: string;
  seats?: { total: number; free: number };
  rooms?: { spaceId: string; name: string; capacity: number; slotMinutes: number; hourlyPrice: number; busy: { startsAt: string; endsAt: string }[] }[];
};

export type Contract = { id: string; version: number; body: string; effectiveFrom: string };
export type Checkout = { paymentId: string; checkoutUrl: string; amount: number };
export type PaymentView = { id: string; status: "pending" | "paid" | "failed" | "refunded"; amount: number; bookingId: string | null; subscriptionId: string | null };
export type CreditStatement = { balance: number; entries: { id: string; amount: number; reason: "refund" | "late_payment" | "payment" | "payout"; createdAt: string }[] };
export type CheckinResult = { result: "granted"; direction: "in" | "out"; autoBookedSeat: boolean; user: { name: string } };

// ---------- reception desk ----------
export type TodayItem = {
  bookingId: string; kind: "seat" | "desk" | "room"; spaceName: string; startsAt: string; endsAt: string;
  status: Booking["status"]; paymentMethod: Booking["paymentMethod"]; amountDue?: number;
  user: { id: string; name: string; nationalIdLast4: string | null; photoKey: string | null };
};
export type NowInside = { inside: number; capacity: number; people: { visitId: string; userId: string; name: string; photoKey: string | null; checkinAt: string }[] };
export type UserHit = {
  id: string; name: string; email: string; phoneNumber: string | null; nationalIdLast4: string | null;
  photoKey: string | null; status: "active" | "suspended"; hasActiveDevice: boolean;
};
export type Shift = { id: string; staffId: string; openedAt: string; closedAt: string | null; expectedCash: number | null; countedCash: number | null; difference: number | null };
export type DeskCheckin = CheckinResult & {
  accessEventId: string; needsReview?: string;
  user: { id: string; name: string; photoKey: string | null; nationalIdLast4: string | null; passkeySynced: boolean | null };
};
export type MemberDetail = {
  user: UserHit;
  subscriptions: { id: string; planName: string; startsAt: string; endsAt: string; status: Subscription["status"]; amountDue: number; payBy: string | null }[];
  bookings: { id: string; kind: Booking["kind"]; spaceName: string; startsAt: string; endsAt: string; status: Booking["status"]; paymentMethod: Booking["paymentMethod"]; amountDue: number }[];
  credit: number; insideVisitId: string | null;
};
