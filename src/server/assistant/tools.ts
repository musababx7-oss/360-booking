// The tools the Claude assistant may call, chosen on the server from the signed-in account's role.
// Separation has two layers:
//  1. A role only gets its own tools: a member's assistant never sees reception or manager tools.
//  2. Every tool calls the existing /api/v1 routes with the user's own session, so the same
//     role and ownership checks that guard the pages guard the assistant (a 403 stays a 403).
// Tools never change anything. An action tool only prepares a signed card; the user presses
// "تأكيد" and /assistant/confirm runs it (see proposals.ts).
import { randomUUID } from "node:crypto";
import { tool, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { tr, type Lang } from "../../lib/i18n";
import type { Role } from "../types";
import { type ActionKind, type Proposal } from "./proposals";

export type ApiCall = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: unknown }>;

export type ToolContext = {
  role: Role;
  /** Suspended accounts get the read tools only. */
  suspended: boolean;
  call: ApiCall;
  /** Shows a confirmation card to the user; returns what the model is told. */
  propose: (p: Omit<Proposal, "uid" | "exp" | "nonce">) => string;
  /** The user's page language: card titles and lines are written in it. Arabic when not given. */
  lang?: Lang;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AssistantTool = SdkMcpToolDefinition<any>;

/** Labels the chat shows while a tool runs (Arabic; English in TOOL_LABELS_EN). */
export const TOOL_LABELS: Record<string, string> = {
  my_bookings: "يراجع حجوزاتك",
  my_subscriptions: "يراجع اشتراكاتك",
  subscription_balance: "يحسب رصيد الاشتراك",
  my_credit: "يراجع رصيدك",
  my_pass: "يتحقق من بطاقة الدخول",
  plans: "يراجع الباقات والأسعار",
  spaces: "يراجع القاعات والمقاعد",
  availability: "يبحث عن الأوقات المتاحة",
  propose_book_seat: "يجهّز حجز المقعد",
  propose_book_room: "يجهّز حجز القاعة",
  propose_cancel_booking: "يجهّز إلغاء الحجز",
  propose_invite_guests: "يجهّز دعوات الضيوف",
  today: "يراجع حجوزات اليوم",
  inside_now: "يراجع من بالداخل",
  find_person: "يبحث عن الشخص",
  person_details: "يفتح ملف الشخص",
  current_shift: "يراجع الوردية",
  propose_book_seat_for: "يجهّز حجز مقعد للعضو",
  propose_book_room_for: "يجهّز حجز قاعة للعضو",
  propose_manual_checkin: "يجهّز تسجيل الدخول اليدوي",
  day_summary: "يجهّز ملخص اليوم",
  visits_to_review: "يراجع الزيارات المعلّقة",
  pending_strikes: "يراجع الإنذارات",
  settings: "يراجع الإعدادات",
  opening_hours: "يراجع ساعات العمل",
  refund_tiers: "يراجع قواعد الاسترداد",
};

const TOOL_LABELS_EN: Record<string, string> = {
  my_bookings: "Checking your bookings", my_subscriptions: "Checking your subscriptions", subscription_balance: "Working out your plan balance",
  my_credit: "Checking your credit", my_pass: "Checking your entry pass", plans: "Checking plans and prices", spaces: "Checking rooms and seats",
  availability: "Looking for free times", propose_book_seat: "Preparing the seat booking", propose_book_room: "Preparing the room booking",
  propose_cancel_booking: "Preparing the cancellation", propose_invite_guests: "Preparing guest invites", today: "Checking today's bookings",
  inside_now: "Checking who is inside", find_person: "Looking for the person", person_details: "Opening the person's account",
  current_shift: "Checking the shift", propose_book_seat_for: "Preparing a seat booking for the member",
  propose_book_room_for: "Preparing a room booking for the member", propose_manual_checkin: "Preparing the manual check-in",
  day_summary: "Preparing the day's summary", visits_to_review: "Checking visits waiting for review", pending_strikes: "Checking strikes",
  settings: "Checking the settings", opening_hours: "Checking opening hours", refund_tiers: "Checking refund rules",
};

/** The label for a running tool in the user's language. */
export const toolLabel = (name: string, lang: Lang = "ar") =>
  (lang === "en" ? TOOL_LABELS_EN[name] ?? "Working" : TOOL_LABELS[name] ?? "يعمل");

const MAX_RESULT = 12_000;
const q = encodeURIComponent;
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Date as YYYY-MM-DD (Benghazi local day)");
const IsoDateTime = z.string().describe("Date and time with offset, e.g. 2027-01-10T10:00:00+02:00 (Benghazi is UTC+2)");
const Id = z.string().min(1).max(64);

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], ...(isError ? { isError: true } : {}) });

/** A read tool: one GET as the user, the JSON answer handed to the model. */
function read<S extends z.ZodRawShape>(ctx: ToolContext, name: string, description: string, shape: S, path: (a: z.infer<z.ZodObject<S>>) => string) {
  return tool(name, description, shape, async (args) => {
    const r = await ctx.call("GET", path(args as z.infer<z.ZodObject<S>>));
    const body = JSON.stringify(r.body);
    if (r.status >= 400) return text(`The system refused (${r.status}): ${body.slice(0, 500)}`, true);
    return text(body.length > MAX_RESULT ? `${body.slice(0, MAX_RESULT)}… (cut)` : body);
  }, { annotations: { readOnlyHint: true }, alwaysLoad: true }) as AssistantTool;
}

/** An action tool: prepares a card the user must confirm. It never calls a changing route itself. */
function action<S extends z.ZodRawShape>(ctx: ToolContext, name: string, description: string, shape: S,
  build: (a: z.infer<z.ZodObject<S>>) => Promise<Omit<Proposal, "uid" | "exp" | "nonce">> | Omit<Proposal, "uid" | "exp" | "nonce">) {
  return tool(name, description, shape, async (args) => text(ctx.propose(await build(args as z.infer<z.ZodObject<S>>))), { alwaysLoad: true }) as AssistantTool;
}

const money = (n: number, lang: Lang) => (lang === "en" ? `LYD ${n.toFixed(2)}` : `${n.toFixed(2)} د.ل`);
const hhmm = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleString(lang === "en" ? "en-GB" : "ar-LY", { timeZone: "Africa/Tripoli", dateStyle: "medium", timeStyle: "short" });
/** Text in the user's language: L(ctx, "عربي", "English"). */
const L = (ctx: ToolContext, ar: string, en: string) => tr(ctx.lang ?? "ar", ar, en);

/** Price line for a room card: the space's hourly price times the hours, looked up as the user. */
async function roomPriceLine(ctx: ToolContext, spaceId: string, startsAt: string, endsAt: string): Promise<{ name: string; price: string }> {
  const r = await ctx.call("GET", "/spaces");
  const sp = Array.isArray(r.body) ? (r.body as { id: string; name: string; hourlyPrice: number | null }[]).find((x) => x.id === spaceId) : undefined;
  const hours = (new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 3_600_000;
  const price = sp?.hourlyPrice != null && hours > 0 ? money(sp.hourlyPrice * hours, ctx.lang ?? "ar") : L(ctx, "يُحسب عند التأكيد", "worked out on confirming");
  return { name: sp?.name ?? spaceId, price };
}

function shared(ctx: ToolContext): AssistantTool[] {
  return [
    read(ctx, "plans", "Membership plans with their prices and what they include.", {}, () => "/plans"),
    read(ctx, "spaces", "Rooms, desks and seats: capacity, booking limits and hourly price.", {}, () => "/spaces"),
    read(ctx, "availability", "Opening hours of a day, free seats, or the busy times of each room on that day.",
      { date: IsoDate, kind: z.enum(["seat", "room"]) }, (a) => `/availability?date=${q(a.date)}&kind=${a.kind}`),
  ];
}

function memberTools(ctx: ToolContext): AssistantTool[] {
  const reads = [
    ...shared(ctx),
    read(ctx, "my_bookings", "The signed-in member's bookings, newest first, with status and amount due.", {}, () => "/me/bookings"),
    read(ctx, "my_subscriptions", "The signed-in member's subscriptions (plan, dates, status).", {}, () => "/me/subscriptions"),
    read(ctx, "subscription_balance", "What is left on one of my subscriptions (room hours, pages).", { subscriptionId: Id },
      (a) => `/subscriptions/${q(a.subscriptionId)}/balance`),
    read(ctx, "my_credit", "The signed-in member's credit balance.", {}, () => "/me/credit"),
    read(ctx, "my_pass", "Whether the member's phone is activated as their entry pass.", {}, () => "/me/attendance-device"),
  ];
  if (ctx.suspended) return reads;
  return [
    ...reads,
    action(ctx, "propose_book_seat", "Prepare a seat booking for one day, paid from one of my subscriptions. Shows the user a card to confirm.",
      { date: IsoDate, subscriptionId: Id }, (a) => ({
        kind: "book_seat", method: "POST", path: "/bookings", body: { kind: "seat", date: a.date, subscriptionId: a.subscriptionId },
        title: L(ctx, "حجز مقعد", "Book a seat"), lines: [L(ctx, `اليوم: ${a.date}`, `Day: ${a.date}`), L(ctx, "من رصيد اشتراكك", "From your subscription")],
      })),
    action(ctx, "propose_book_room", "Prepare a room booking for me. paymentMethod: online (pay after confirming) or included (from my plan balance, needs subscriptionId).",
      { spaceId: Id, startsAt: IsoDateTime, endsAt: IsoDateTime, attendees: z.number().int().min(1).max(500),
        paymentMethod: z.enum(["online", "included"]), subscriptionId: Id.optional() }, async (a) => {
        const { name, price } = await roomPriceLine(ctx, a.spaceId, a.startsAt, a.endsAt);
        return {
          kind: "book_room", method: "POST", path: "/bookings",
          body: { kind: "room", spaceId: a.spaceId, startsAt: a.startsAt, endsAt: a.endsAt, attendees: a.attendees, paymentMethod: a.paymentMethod,
            ...(a.subscriptionId ? { subscriptionId: a.subscriptionId } : {}) },
          title: L(ctx, "حجز قاعة", "Book a meeting room"), lines: [L(ctx, `القاعة: ${name}`, `Room: ${name}`), L(ctx, `من ${hhmm(a.startsAt, "ar")} إلى ${hhmm(a.endsAt, "ar")}`, `From ${hhmm(a.startsAt, "en")} to ${hhmm(a.endsAt, "en")}`), L(ctx, `عدد الحضور: ${a.attendees}`, `Attendees: ${a.attendees}`),
            a.paymentMethod === "included" ? L(ctx, "الدفع: من رصيد الباقة", "Payment: from your plan balance") : L(ctx, `السعر: ${price} (الدفع بعد التأكيد)`, `Price: ${price} (pay after confirming)`)],
        };
      }),
    action(ctx, "propose_cancel_booking", "Prepare cancelling one of my bookings. Look up the refund rule first and tell the user.",
      { bookingId: Id }, (a) => ({
        kind: "cancel_booking", method: "PATCH", path: `/bookings/${q(a.bookingId)}`, body: { action: "cancel" },
        title: L(ctx, "إلغاء حجز", "Cancel a booking"), lines: [L(ctx, `رقم الحجز: ${a.bookingId.slice(0, 8)}`, `Booking: ${a.bookingId.slice(0, 8)}`), L(ctx, "يُطبّق الاسترداد حسب قواعد المساحة", "The space's refund rules apply")],
      })),
    action(ctx, "propose_invite_guests", "Prepare invite links for guests to my room booking.",
      { bookingId: Id, count: z.number().int().min(1).max(50) }, (a) => ({
        kind: "invite_guests", method: "POST", path: `/bookings/${q(a.bookingId)}/invites`, body: { count: a.count },
        title: L(ctx, "دعوة ضيوف", "Invite guests"), lines: [L(ctx, `رقم الحجز: ${a.bookingId.slice(0, 8)}`, `Booking: ${a.bookingId.slice(0, 8)}`), L(ctx, `عدد الدعوات: ${a.count}`, `Invites: ${a.count}`)],
      })),
  ];
}

function receptionTools(ctx: ToolContext): AssistantTool[] {
  return [
    ...shared(ctx),
    read(ctx, "today", "Today's bookings at the desk, with who has arrived and what is still due.", {}, () => "/reception/today"),
    read(ctx, "inside_now", "Who is inside right now, and the capacity.", {}, () => "/reception/now"),
    read(ctx, "find_person", "Find a person by name, email or phone (at least 2 characters).", { q: z.string().min(2).max(100) },
      (a) => `/reception/users?q=${q(a.q)}`),
    read(ctx, "person_details", "One person's account: subscriptions, bookings with amounts due, credit, whether inside.", { userId: Id },
      (a) => `/reception/users/${q(a.userId)}`),
    read(ctx, "current_shift", "The reception shift that is open now, if any.", {}, () => "/shifts/current"),
    action(ctx, "propose_book_seat_for", "Prepare a seat booking for a member, from one of their subscriptions.",
      { userId: Id, date: IsoDate, subscriptionId: Id }, (a) => ({
        kind: "book_seat_for", method: "POST", path: "/bookings", body: { kind: "seat", date: a.date, subscriptionId: a.subscriptionId, userId: a.userId },
        title: L(ctx, "حجز مقعد لعضو", "Book a seat for a member"), lines: [L(ctx, `العضو: ${a.userId.slice(0, 12)}`, `Member: ${a.userId.slice(0, 12)}`), L(ctx, `اليوم: ${a.date}`, `Day: ${a.date}`)],
      })),
    action(ctx, "propose_book_room_for", "Prepare a room booking for a member. paymentMethod: cash (collected at the desk screens) or included (needs subscriptionId).",
      { userId: Id, spaceId: Id, startsAt: IsoDateTime, endsAt: IsoDateTime, attendees: z.number().int().min(1).max(500),
        paymentMethod: z.enum(["cash", "included"]), subscriptionId: Id.optional() }, async (a) => {
        const { name, price } = await roomPriceLine(ctx, a.spaceId, a.startsAt, a.endsAt);
        return {
          kind: "book_room_for", method: "POST", path: "/bookings",
          body: { kind: "room", spaceId: a.spaceId, startsAt: a.startsAt, endsAt: a.endsAt, attendees: a.attendees, paymentMethod: a.paymentMethod,
            userId: a.userId, ...(a.subscriptionId ? { subscriptionId: a.subscriptionId } : {}) },
          title: L(ctx, "حجز قاعة لعضو", "Book a meeting room for a member"), lines: [L(ctx, `العضو: ${a.userId.slice(0, 12)}`, `Member: ${a.userId.slice(0, 12)}`), L(ctx, `القاعة: ${name}`, `Room: ${name}`), L(ctx, `من ${hhmm(a.startsAt, "ar")} إلى ${hhmm(a.endsAt, "ar")}`, `From ${hhmm(a.startsAt, "en")} to ${hhmm(a.endsAt, "en")}`),
            a.paymentMethod === "included" ? L(ctx, "الدفع: من رصيد الباقة", "Payment: from the plan balance") : L(ctx, `السعر: ${price} (يُستلم من شاشة الاستقبال)`, `Price: ${price} (collected on the reception screens)`)],
        };
      }),
    action(ctx, "propose_cancel_booking", "Prepare cancelling a booking. Reception must give a reason.",
      { bookingId: Id, reason: z.string().min(1).max(500) }, (a) => ({
        kind: "cancel_booking", method: "PATCH", path: `/bookings/${q(a.bookingId)}`, body: { action: "cancel", reason: a.reason },
        title: L(ctx, "إلغاء حجز", "Cancel a booking"), lines: [L(ctx, `رقم الحجز: ${a.bookingId.slice(0, 8)}`, `Booking: ${a.bookingId.slice(0, 8)}`), L(ctx, `السبب: ${a.reason}`, `Reason: ${a.reason}`)],
      })),
    action(ctx, "propose_manual_checkin", "Prepare a manual check-in or check-out for a person (audited). Give the reason.",
      { userId: Id, direction: z.enum(["in", "out"]), reason: z.string().min(1).max(300) }, (a) => ({
        kind: "manual_checkin", method: "POST", path: "/reception/checkins",
        body: { clientEventId: randomUUID(), userId: a.userId, direction: a.direction, reason: a.reason },
        title: a.direction === "in" ? L(ctx, "تسجيل دخول يدوي", "Manual check-in") : L(ctx, "تسجيل خروج يدوي", "Manual check-out"),
        lines: [L(ctx, `الشخص: ${a.userId.slice(0, 12)}`, `Person: ${a.userId.slice(0, 12)}`), L(ctx, `السبب: ${a.reason}`, `Reason: ${a.reason}`)],
      })),
  ];
}

/** The manager's assistant reads only; settings and strikes stay on the /admin pages. */
function managerTools(ctx: ToolContext): AssistantTool[] {
  return [
    read(ctx, "day_summary", "Revenue (cash and online), bookings, people inside and items waiting for review on one day.", { date: IsoDate.optional() },
      (a) => `/admin/summary${a.date ? `?date=${q(a.date)}` : ""}`),
    read(ctx, "visits_to_review", "Visits flagged for the manager's review on a day.", { date: IsoDate },
      (a) => `/admin/visits?date=${q(a.date)}&needsReview=true`),
    read(ctx, "pending_strikes", "Account-sharing strikes and their status.", {}, () => "/admin/strikes"),
    read(ctx, "settings", "The current settings (release delay, prices for extras, assistant limits...).", {}, () => "/admin/settings"),
    read(ctx, "plans", "All plans, including inactive ones.", {}, () => "/admin/plans"),
    read(ctx, "spaces", "All spaces, including those in maintenance.", {}, () => "/admin/spaces"),
    read(ctx, "opening_hours", "Opening hours per weekday.", {}, () => "/admin/opening-hours"),
    read(ctx, "refund_tiers", "Refund rules by booking kind and notice.", {}, () => "/admin/refund-tiers"),
  ];
}

export function toolsFor(ctx: ToolContext): AssistantTool[] {
  switch (ctx.role) {
    case "manager": return managerTools(ctx);
    case "reception": return receptionTools(ctx);
    default: return memberTools(ctx); // subscriber and guest
  }
}

/** Which action kinds a role may confirm. Checked again when the card is confirmed. */
export const ACTIONS_BY_ROLE: Record<Role, ActionKind[]> = {
  subscriber: ["book_seat", "book_room", "cancel_booking", "invite_guests"],
  guest: ["book_seat", "book_room", "cancel_booking", "invite_guests"],
  reception: ["book_seat_for", "book_room_for", "cancel_booking", "manual_checkin"],
  manager: [],
};
