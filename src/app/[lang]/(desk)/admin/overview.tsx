"use client";
import Link from "next/link";
import { BanknoteIcon, CalendarCheckIcon, ShieldAlertIcon, UserCheckIcon, UsersIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Stagger, StaggerItem } from "@/components/motion";
import { useLoad } from "@/components/use-load";
import { useFormat, useT } from "@/components/lang";
import { AdminTitle } from "./admin-shell";

type Summary = {
  date: string; revenueToday: number; cashToday: number; onlineToday: number; bookingsToday: number;
  insideNow: number; capacity: number; pendingReview: number; pendingStrikes: number;
};

function Stat({ href, icon: Icon, label, value, hint, alert }: { href?: string; icon: typeof UsersIcon; label: string; value: React.ReactNode; hint: string; alert?: boolean }) {
  const card = (
    <Card className={`h-full transition-shadow ${href ? "hover:shadow-soft" : ""} ${alert ? "ring-2 ring-primary" : ""}`}>
      <CardHeader>
        <CardDescription className="flex items-center gap-2"><Icon className="size-4 text-primary" aria-hidden />{label}</CardDescription>
        <CardTitle className="text-4xl">{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">{hint}</CardContent>
    </Card>
  );
  return href ? <Link href={href} className="block h-full rounded-lg focus-visible:outline-2 focus-visible:outline-primary">{card}</Link> : card;
}

export function Overview() {
  const { data: s } = useLoad<Summary>("/admin/summary");
  const t = useT();
  const { money } = useFormat();
  const v = <T,>(f: (s: Summary) => T) => (s ? f(s) : "…");
  return (
    <>
      <AdminTitle title={t("نظرة عامة", "Overview")} description={t("اليوم بأرقامه، وما ينتظر قرارك.", "Today in numbers, and what is waiting for your decision.")} />
      <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StaggerItem><Stat icon={BanknoteIcon} label={t("إيراد اليوم", "Revenue today")} value={v((x) => money(x.revenueToday))} hint={s ? t(`نقدًا ${money(s.cashToday)} · إلكترونيًا ${money(s.onlineToday)}`, `Cash ${money(s.cashToday)} · Online ${money(s.onlineToday)}`) : "…"} /></StaggerItem>
        <StaggerItem><Stat icon={UsersIcon} label={t("بالداخل الآن", "Inside now")} value={v((x) => `${x.insideNow} / ${x.capacity}`)} hint={t("من سعة المقاعد والمكاتب", "Of seat and desk capacity")} /></StaggerItem>
        <StaggerItem><Stat icon={CalendarCheckIcon} label={t("حجوزات اليوم", "Bookings today")} value={v((x) => x.bookingsToday)} hint={t("مقاعد ومكاتب وقاعات", "Seats, desks and rooms")} /></StaggerItem>
        <StaggerItem><Stat href="/admin/visits" icon={UserCheckIcon} label={t("زيارات للمراجعة", "Visits to review")} value={v((x) => x.pendingReview)} hint={t("كل ما لم يُراجع بعد", "Everything not reviewed yet")} alert={!!s?.pendingReview} /></StaggerItem>
        <StaggerItem><Stat href="/admin/strikes" icon={ShieldAlertIcon} label={t("بلاغات بانتظار قرارك", "Reports awaiting your decision")} value={v((x) => x.pendingStrikes)} hint={t("مشاركة حساب أبلغ عنها الاستقبال", "Account sharing reported by reception")} alert={!!s?.pendingStrikes} /></StaggerItem>
      </Stagger>
    </>
  );
}
