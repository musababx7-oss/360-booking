"use client";
import Link from "next/link";
import { BanknoteIcon, CalendarCheckIcon, ShieldAlertIcon, UserCheckIcon, UsersIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Stagger, StaggerItem } from "@/components/motion";
import { useLoad } from "@/components/use-load";
import { money } from "@/lib/format";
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
  const v = <T,>(f: (s: Summary) => T) => (s ? f(s) : "…");
  return (
    <>
      <AdminTitle title="نظرة عامة" description="اليوم بأرقامه، وما ينتظر قرارك." />
      <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StaggerItem><Stat icon={BanknoteIcon} label="إيراد اليوم" value={v((x) => money(x.revenueToday))} hint={s ? `نقدًا ${money(s.cashToday)} · إلكترونيًا ${money(s.onlineToday)}` : "…"} /></StaggerItem>
        <StaggerItem><Stat icon={UsersIcon} label="بالداخل الآن" value={v((x) => `${x.insideNow} / ${x.capacity}`)} hint="من سعة المقاعد والمكاتب" /></StaggerItem>
        <StaggerItem><Stat icon={CalendarCheckIcon} label="حجوزات اليوم" value={v((x) => x.bookingsToday)} hint="مقاعد ومكاتب وقاعات" /></StaggerItem>
        <StaggerItem><Stat href="/admin/visits" icon={UserCheckIcon} label="زيارات للمراجعة" value={v((x) => x.pendingReview)} hint="كل ما لم يُراجع بعد" alert={!!s?.pendingReview} /></StaggerItem>
        <StaggerItem><Stat href="/admin/strikes" icon={ShieldAlertIcon} label="بلاغات بانتظار قرارك" value={v((x) => x.pendingStrikes)} hint="مشاركة حساب أبلغ عنها الاستقبال" alert={!!s?.pendingStrikes} /></StaggerItem>
      </Stagger>
    </>
  );
}
