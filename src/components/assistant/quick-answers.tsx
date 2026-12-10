"use client";
// Instant answers in the assistant panel: the common questions, answered straight from the platform's own API
// as a small card, without asking Claude. They cost no assistant messages, so members and staff keep their
// daily messages for the questions that need the assistant.
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, CircleDollarSign, DoorOpen, LayoutDashboard, ListChecks, QrCode, Ticket, Users, Wallet, Zap } from "lucide-react";
import { useFormat, useT } from "@/components/lang";
import { Loader } from "@/components/ui/loader";
import { api, errorText } from "@/lib/api";
import { localDay } from "@/lib/format";
import type { Availability, Booking, CreditStatement, NowInside, Shift, Subscription, TodayItem } from "@/lib/types";
import type { Area } from "./use-assistant";

export type QuickKind = "my_bookings" | "my_plan" | "my_credit" | "free_today" | "my_pass" | "inside_now" | "today" | "shift" | "summary";

type Quick = { kind: QuickKind; icon: typeof Zap; ar: string; en: string };

const QUICK: Record<Area, Quick[]> = {
  member: [
    { kind: "my_bookings", icon: CalendarDays, ar: "حجوزاتي القادمة", en: "My upcoming bookings" },
    { kind: "my_plan", icon: Ticket, ar: "رصيد اشتراكي", en: "My plan balance" },
    { kind: "free_today", icon: DoorOpen, ar: "المتاح اليوم", en: "Free today" },
    { kind: "my_credit", icon: Wallet, ar: "رصيدي", en: "My credit" },
    { kind: "my_pass", icon: QrCode, ar: "بطاقة الدخول", en: "Entry pass" },
  ],
  reception: [
    { kind: "inside_now", icon: Users, ar: "من بالداخل", en: "Who's inside" },
    { kind: "today", icon: ListChecks, ar: "حجوزات اليوم", en: "Today's bookings" },
    { kind: "free_today", icon: DoorOpen, ar: "المتاح اليوم", en: "Free today" },
    { kind: "shift", icon: CircleDollarSign, ar: "ورديتي", en: "My shift" },
  ],
  manager: [
    { kind: "summary", icon: LayoutDashboard, ar: "ملخص اليوم", en: "Today's summary" },
    { kind: "inside_now", icon: Users, ar: "من بالداخل", en: "Who's inside" },
    { kind: "free_today", icon: DoorOpen, ar: "المتاح اليوم", en: "Free today" },
  ],
};

/** The row of instant-answer buttons. */
export function QuickAnswers({ area, onPick }: { area: Area; onPick: (k: QuickKind) => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Zap className="size-3 text-primary" aria-hidden />
        {t("إجابات فورية، لا تُحسب من رسائلك", "Instant answers, they don't use your messages")}
      </p>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {QUICK[area].map((q) => (
          <button key={q.kind} type="button" onClick={() => onPick(q.kind)}
            className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-primary/30 bg-tint px-3 text-xs font-bold text-brand-deep transition-colors hover:bg-primary hover:text-primary-foreground active:scale-[0.97]">
            <q.icon className="size-3.5" aria-hidden />{t(q.ar, q.en)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** One instant answer, shown in the chat like a reply. */
export function QuickCard({ kind }: { kind: QuickKind }) {
  const t = useT();
  const title = Object.values(QUICK).flat().find((q) => q.kind === kind)!;
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><Zap className="size-3 text-primary" aria-hidden />{t("إجابة فورية", "Instant answer")}</span>
      <div className="w-full max-w-[92%] rounded-2xl rounded-es-sm border bg-background px-3.5 py-3 text-sm">
        <p className="mb-2 flex items-center gap-1.5 font-bold"><title.icon className="size-4 text-primary" aria-hidden />{t(title.ar, title.en)}</p>
        <Body kind={kind} />
      </div>
    </div>
  );
}

function useData<T>(path: string) {
  const [s, setS] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let live = true;
    api<T>(path).then((data) => live && setS({ data }), (e) => live && setS({ error: errorText(e) }));
    return () => { live = false; };
  }, [path]);
  return s;
}

const Line = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 border-b border-dashed py-1 last:border-0">
    <span className="text-muted-foreground">{label}</span><span className="font-bold">{value}</span>
  </div>
);

function Wait({ error }: { error?: string }) {
  return error ? <p className="text-destructive">{error}</p> : <Loader variant="typing" size="sm" />;
}

function Body({ kind }: { kind: QuickKind }) {
  switch (kind) {
    case "my_bookings": return <MyBookings />;
    case "my_plan": return <MyPlan />;
    case "my_credit": return <MyCredit />;
    case "free_today": return <FreeToday />;
    case "my_pass": return <MyPass />;
    case "inside_now": return <InsideNow />;
    case "today": return <Today />;
    case "shift": return <MyShift />;
    case "summary": return <Summary />;
  }
}

function MyBookings() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<Booking[]>("/me/bookings");
  if (!data) return <Wait error={error} />;
  const now = new Date().toISOString();
  const next = data.filter((b) => b.endsAt > now && ["pending_payment", "confirmed", "checked_in"].includes(b.status))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 4);
  if (!next.length) return <p className="text-muted-foreground">{t("لا توجد حجوزات قادمة.", "No upcoming bookings.")} <Link href="/book" className="font-bold text-primary">{t("احجز الآن", "Book now")}</Link></p>;
  return (
    <div>
      {next.map((b) => (
        <Line key={b.id} label={`${b.spaceName}`} value={<span dir="auto">{f.dateShort(b.startsAt)} · {f.time(b.startsAt)}{b.status === "pending_payment" ? ` · ${t("غير مدفوع", "unpaid")}` : ""}</span>} />
      ))}
      <Link href="/me" className="mt-2 inline-block text-xs font-bold text-primary">{t("كل حجوزاتي", "All my bookings")}</Link>
    </div>
  );
}

function MyPlan() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<Subscription[]>("/me/subscriptions");
  const sub = data?.find((s) => s.status === "active");
  const bal = useBalance(sub?.id);
  if (!data) return <Wait error={error} />;
  if (!sub) return <p className="text-muted-foreground">{t("لا يوجد اشتراك فعّال.", "No active plan.")} <Link href="/plans" className="font-bold text-primary">{t("اختر خطة", "Choose a plan")}</Link></p>;
  return (
    <div>
      <Line label={t("الخطة", "Plan")} value={sub.planName} />
      <Line label={t("ينتهي", "Ends")} value={f.dateShort(sub.endsAt)} />
      {bal && sub.roomMinutesQuota > 0 && <Line label={t("ساعات القاعات المتبقية", "Room hours left")} value={(bal.roomMinutes.left / 60).toLocaleString("en", { maximumFractionDigits: 1 })} />}
      {bal && sub.printPagesQuota > 0 && <Line label={t("صفحات الطباعة المتبقية", "Print pages left")} value={bal.printPages.left} />}
    </div>
  );
}

type Balance = { printPages: { left: number }; roomMinutes: { left: number } };
function useBalance(id: string | undefined) {
  const [b, setB] = useState<Balance | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    api<Balance>(`/subscriptions/${id}/balance`).then((x) => live && setB(x), () => {});
    return () => { live = false; };
  }, [id]);
  return b;
}

function MyCredit() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<CreditStatement>("/me/credit");
  if (!data) return <Wait error={error} />;
  return (
    <div>
      <Line label={t("رصيدك", "Your credit")} value={f.money(data.balance)} />
      <p className="mt-1 text-xs text-muted-foreground">{t("يُستعمل تلقائيًا عند الدفع.", "It's used automatically when you pay.")}</p>
    </div>
  );
}

function FreeToday() {
  const t = useT();
  const f = useFormat();
  const day = localDay();
  const seats = useData<Availability>(`/availability?date=${day}&kind=seat`);
  const rooms = useData<Availability>(`/availability?date=${day}&kind=room`);
  if (!seats.data && !rooms.data) return <Wait error={seats.error && rooms.error ? t("المساحة مغلقة اليوم.", "The space is closed today.") : undefined} />;
  const now = new Date().toISOString();
  return (
    <div>
      {seats.data?.seats && <Line label={t("مقاعد متاحة", "Free seats")} value={`${seats.data.seats.free} / ${seats.data.seats.total}`} />}
      {(rooms.data?.rooms ?? []).map((r) => {
        const busyNow = r.busy.some((b) => b.startsAt <= now && now < b.endsAt);
        return <Line key={r.spaceId} label={r.name} value={busyNow ? t("مشغولة الآن", "Busy now") : t("متاحة الآن", "Free now")} />;
      })}
      {(seats.data ?? rooms.data) && (
        <p className="mt-1 text-xs text-muted-foreground">{t("ساعات اليوم", "Today's hours")}: <span dir="ltr">{f.time((seats.data ?? rooms.data)!.opensAt)} – {f.time((seats.data ?? rooms.data)!.closesAt)}</span></p>
      )}
    </div>
  );
}

function MyPass() {
  const t = useT();
  const { data, error } = useData<{ active: boolean } | null>("/me/attendance-device");
  if (data === undefined) return <Wait error={error} />;
  const active = !!data?.active;
  return (
    <div className="flex flex-col gap-2">
      <p>{active ? t("هاتفك مفعّل لبطاقة الدخول.", "Your phone is activated as your entry pass.") : t("لم يُفعَّل هاتف بعد. أرسل صورتك من حسابك ثم اطلب التفعيل من الاستقبال.", "No phone is activated yet. Send your photo from your account, then ask reception to activate it.")}</p>
      <Link href="/me/pass" className="text-xs font-bold text-primary">{t("افتح بطاقة الدخول", "Open the entry pass")}</Link>
    </div>
  );
}

function InsideNow() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<NowInside>("/reception/now");
  if (!data) return <Wait error={error} />;
  return (
    <div>
      <Line label={t("بالداخل", "Inside")} value={`${data.inside} / ${data.capacity}`} />
      {data.people.slice(0, 6).map((p) => <Line key={p.visitId} label={p.name} value={<span dir="ltr">{f.time(p.checkinAt)}</span>} />)}
      {data.people.length > 6 && <p className="mt-1 text-xs text-muted-foreground">{t(`و${data.people.length - 6} آخرون`, `and ${data.people.length - 6} more`)}</p>}
    </div>
  );
}

function Today() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<TodayItem[]>("/reception/today");
  if (!data) return <Wait error={error} />;
  if (!data.length) return <p className="text-muted-foreground">{t("لا حجوزات اليوم.", "No bookings today.")}</p>;
  const arrived = data.filter((b) => b.status === "checked_in" || b.status === "completed").length;
  const due = data.filter((b) => (b.amountDue ?? 0) > 0).length;
  return (
    <div>
      <Line label={t("الحجوزات", "Bookings")} value={data.length} />
      <Line label={t("حضروا", "Arrived")} value={arrived} />
      <Line label={t("عليهم مبلغ", "Still owe money")} value={due} />
      {data.slice(0, 4).map((b) => <Line key={b.bookingId} label={b.user.name} value={<span dir="ltr">{f.time(b.startsAt)}</span>} />)}
    </div>
  );
}

function MyShift() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<Shift | null>("/shifts/current");
  if (data === undefined) return <Wait error={error} />;
  if (!data) return <p className="text-muted-foreground">{t("لا توجد وردية مفتوحة. افتحها من شاشة الاستقبال.", "No shift is open. Open one from the reception screen.")}</p>;
  return (
    <div>
      <Line label={t("فُتحت", "Opened")} value={<span dir="ltr">{f.time(data.openedAt)}</span>} />
      {data.expectedCash != null && <Line label={t("النقد المتوقع", "Expected cash")} value={f.money(data.expectedCash)} />}
    </div>
  );
}

function Summary() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useData<{ revenueToday: number; cashToday: number; onlineToday: number; bookingsToday: number; insideNow: number; capacity: number; pendingReview: number; pendingStrikes: number }>("/admin/summary");
  if (!data) return <Wait error={error} />;
  return (
    <div>
      <Line label={t("إيراد اليوم", "Revenue today")} value={f.money(data.revenueToday)} />
      <Line label={t("نقدًا / إلكترونيًا", "Cash / online")} value={`${f.money(data.cashToday)} / ${f.money(data.onlineToday)}`} />
      <Line label={t("حجوزات اليوم", "Bookings today")} value={data.bookingsToday} />
      <Line label={t("بالداخل الآن", "Inside now")} value={`${data.insideNow} / ${data.capacity}`} />
      <Line label={t("زيارات للمراجعة", "Visits to review")} value={data.pendingReview} />
      <Line label={t("بلاغات معلّقة", "Pending strikes")} value={data.pendingStrikes} />
    </div>
  );
}
