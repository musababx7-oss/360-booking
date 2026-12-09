"use client";
// My account: plans, bookings and credit, with paying and cancelling in place.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { QrCodeIcon, WalletIcon } from "lucide-react";
import { FadeUp, Stagger, StaggerItem } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/components/use-me";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { Booking, CreditStatement, Subscription } from "@/lib/types";
import { BookingCard } from "./booking-card";
import { MyPhotos } from "./my-photos";
import { SubscriptionCard } from "./subscription-card";

const LIVE: Booking["status"][] = ["pending_payment", "confirmed", "checked_in"];

export function MePage() {
  const { me } = useMe();
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [credit, setCredit] = useState<number | null>(null);

  const load = useCallback(() => {
    api<Subscription[]>("/me/subscriptions").then(setSubs, () => setSubs([]));
    api<Booking[]>("/me/bookings").then(setBookings, () => setBookings([]));
    api<CreditStatement>("/me/credit").then((c) => setCredit(c.balance), () => setCredit(0));
  }, []);
  useEffect(() => { if (me) load(); }, [me, load]);

  if (!me) return <div className="mx-auto max-w-4xl px-4 py-12"><Skeleton className="h-96 rounded-lg" /></div>;

  const upcoming = (bookings ?? []).filter((b) => LIVE.includes(b.status)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = (bookings ?? []).filter((b) => !LIVE.includes(b.status)).slice(0, 10);
  const shownSubs = (subs ?? []).filter((s) => s.status !== "cancelled");

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 px-4 py-12">
      <FadeUp className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="font-light text-muted-foreground">أهلًا،</p>
          <h1 className="text-4xl">{me.name}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button nativeButton={false} render={<Link href="/me/pass" />}><QrCodeIcon data-icon="inline-start" />بطاقة الدخول</Button>
          <Button variant="outline" nativeButton={false} render={<Link href="/book" />}>احجز</Button>
        </div>
      </FadeUp>

      {credit !== null && credit > 0 && (
        <Card className="bg-tint ring-0">
          <CardContent className="flex items-center gap-3">
            <WalletIcon className="size-6 text-primary" aria-hidden />
            <p>رصيدك في الحساب: <b>{money(credit)}</b> <span className="text-sm text-muted-foreground">— يُستعمل للدفع، أو يُصرف لك من الإدارة.</span></p>
          </CardContent>
        </Card>
      )}

      <MyPhotos />

      <section className="flex flex-col gap-4" aria-labelledby="subs-h">
        <h2 id="subs-h" className="text-2xl">اشتراكاتي</h2>
        {subs === null ? <Skeleton className="h-40 rounded-lg" /> : shownSubs.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>لا يوجد اشتراك بعد</EmptyTitle>
              <EmptyDescription>اختر خطة يومية أو شهرية لتحجز مقعدك.</EmptyDescription>
            </EmptyHeader>
            <Button nativeButton={false} render={<Link href="/plans" />}>الخطط والأسعار</Button>
          </Empty>
        ) : (
          <Stagger className="grid gap-4 md:grid-cols-2">
            {shownSubs.map((s) => <StaggerItem key={s.id}><SubscriptionCard sub={s} onChange={load} /></StaggerItem>)}
          </Stagger>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="book-h">
        <h2 id="book-h" className="text-2xl">حجوزاتي القادمة</h2>
        {bookings === null ? <Skeleton className="h-40 rounded-lg" /> : upcoming.length === 0 ? (
          <p className="text-muted-foreground">لا توجد حجوزات قادمة. <Link className="font-bold text-primary underline-offset-4 hover:underline" href="/book">احجز الآن</Link></p>
        ) : (
          <Stagger className="flex flex-col gap-3">
            {upcoming.map((b) => <StaggerItem key={b.id}><BookingCard booking={b} onChange={load} /></StaggerItem>)}
          </Stagger>
        )}
      </section>

      {past.length > 0 && (
        <section className="flex flex-col gap-4" aria-labelledby="past-h">
          <h2 id="past-h" className="text-2xl">السابقة</h2>
          <Card>
            <CardHeader className="sr-only"><CardTitle>الحجوزات السابقة</CardTitle></CardHeader>
            <CardContent className="flex flex-col divide-y">
              {past.map((b) => <BookingCard key={b.id} booking={b} onChange={load} compact />)}
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
}
