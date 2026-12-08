"use client";
// Today's expected people, who is inside now, and cash still to take.
import { useCallback, useEffect, useState } from "react";
import { ArmchairIcon, DoorOpenIcon, LogOutIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorText } from "@/lib/api";
import { time } from "@/lib/format";
import type { NowInside, TodayItem } from "@/lib/types";
import { BookingStatus } from "../../(site)/me/status";
import { CashDialog } from "./cash-dialog";
import { Last4, PersonPhoto } from "./person";

export function Today({ onOpenMember }: { onOpenMember: (userId: string) => void }) {
  const [items, setItems] = useState<TodayItem[] | null>(null);
  const [now, setNow] = useState<NowInside | null>(null);
  const [cashFor, setCashFor] = useState<TodayItem | null>(null);

  const load = useCallback(() => {
    api<TodayItem[]>("/reception/today").then(setItems, (e) => toast.error(errorText(e)));
    api<NowInside>("/reception/now").then(setNow, () => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function checkout(visitId: string, name: string) {
    try {
      await api(`/reception/visits/${visitId}/checkout`, { method: "POST" });
      toast.success(`سُجّل خروج ${name}.`);
      load();
    } catch (e) {
      toast.error(errorText(e));
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <Card>
        <CardHeader>
          <CardTitle>المتوقعون اليوم</CardTitle>
          <CardDescription>{items ? `${items.length} حجز` : "…"}</CardDescription>
          <CardAction><Button size="icon" variant="ghost" onClick={load} aria-label="تحديث"><RefreshCwIcon /></Button></CardAction>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          {items === null ? <Skeleton className="h-40" /> : items.length === 0 ? <p className="py-6 text-muted-foreground">لا توجد حجوزات اليوم.</p> : items.map((b) => {
            const Icon = b.kind === "room" ? DoorOpenIcon : ArmchairIcon;
            const owesCash = b.status === "pending_payment" && b.paymentMethod === "cash";
            return (
              <div key={b.bookingId} className="flex flex-wrap items-center gap-3 py-3">
                <button type="button" className="flex items-center gap-3 text-start" onClick={() => onOpenMember(b.user.id)}>
                  <PersonPhoto name={b.user.name} photoKey={b.user.photoKey} />
                  <span className="flex flex-col">
                    <span className="font-bold">{b.user.name}</span>
                    <Last4 last4={b.user.nationalIdLast4} />
                  </span>
                </button>
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Icon className="size-4" aria-hidden />{b.spaceName}
                  {b.kind === "room" && <span dir="ltr">· {time(b.startsAt)}–{time(b.endsAt)}</span>}
                </span>
                <span className="ms-auto flex items-center gap-2">
                  <BookingStatus s={b.status} />
                  {owesCash && <Button size="sm" onClick={() => setCashFor(b)}>استلم نقدًا</Button>}
                </span>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>بالداخل الآن</CardTitle>
          <CardAction>{now && <Badge variant="secondary" className="text-base">{now.inside} / {now.capacity}</Badge>}</CardAction>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          {now === null ? <Skeleton className="h-32" /> : now.people.length === 0 ? <p className="py-4 text-muted-foreground">لا أحد بالداخل.</p> : now.people.map((p) => (
            <div key={p.visitId} className="flex items-center gap-3 py-2.5">
              <PersonPhoto name={p.name} photoKey={p.photoKey} />
              <span className="flex flex-col">
                <span className="font-bold">{p.name}</span>
                <span className="text-sm text-muted-foreground">دخل {time(p.checkinAt)}</span>
              </span>
              <Button size="sm" variant="ghost" className="ms-auto" onClick={() => checkout(p.visitId, p.name)} aria-label={`سجّل خروج ${p.name}`}>
                <LogOutIcon data-icon="inline-start" />خروج
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {cashFor && (
        <CashDialog key={cashFor.bookingId} open onOpenChange={(o) => !o && setCashFor(null)} target={{ bookingId: cashFor.bookingId }}
          amountDue={cashFor.amountDue} label={`${cashFor.user.name} · ${cashFor.spaceName}`} onPaid={load} />
      )}
    </div>
  );
}
