"use client";
// What a person owes and holds: plans and bookings to collect cash for, credit, and whether they are inside now.
import { useCallback, useEffect, useState } from "react";
import { LogOutIcon, WalletIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorText } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import type { MemberDetail } from "@/lib/types";
import { BookingStatus, SubStatus } from "../../(site)/me/status";
import { CashDialog } from "./cash-dialog";

type CashFor = { target: { bookingId: string } | { subscriptionId: string }; label: string; amountDue: number };

export function MemberAccount({ userId, name }: { userId: string; name: string }) {
  const t = useT();
  const { dateShort, money, time } = useFormat();
  const [d, setD] = useState<MemberDetail | null>(null);
  const [cashFor, setCashFor] = useState<CashFor | null>(null);

  const load = useCallback(() => {
    api<MemberDetail>(`/reception/users/${userId}`).then(setD, (e) => toast.error(errorText(e)));
  }, [userId]);
  useEffect(load, [load]);

  async function checkout() {
    if (!d?.insideVisitId) return;
    try {
      await api(`/reception/visits/${d.insideVisitId}/checkout`, { method: "POST" });
      toast.success(t(`سُجّل خروج ${name}.`, `${name} checked out.`));
      load();
    } catch (e) {
      toast.error(errorText(e));
    }
  }

  if (!d) return <Skeleton className="h-32" />;
  return (
    <div className="flex flex-col gap-4">
      {d.photoKeys.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-sm text-muted-foreground">{t(`صوره (${d.photoKeys.length})، الأحدث أولًا. قارنها بالوجه.`, `Photos (${d.photoKeys.length}), newest first. Compare them with the face.`)}</span>
          <div className="flex flex-wrap gap-2">
            {d.photoKeys.map((k, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- private, session-bound image from our own API
              <img key={k} src={`/api/v1/photos/${k}`} alt={t(`صورة ${name} ${i + 1}`, `Photo ${i + 1} of ${name}`)} className="size-24 rounded-lg object-cover ring-1 ring-border" />
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {d.insideVisitId ? (
          <>
            <span className="font-bold text-success">{t("بالداخل الآن", "Inside now")}</span>
            <Button size="sm" variant="outline" onClick={checkout}><LogOutIcon data-icon="inline-start" />{t("سجّل خروجه", "Check out")}</Button>
          </>
        ) : <span className="text-muted-foreground">{t("ليس بالداخل", "Not inside")}</span>}
        {d.credit > 0 && <span className="flex items-center gap-1.5"><WalletIcon className="size-4 text-primary" aria-hidden />{t(`رصيد ${money(d.credit)}`, `Credit ${money(d.credit)}`)}</span>}
      </div>

      <div className="flex flex-col divide-y rounded-lg border">
        {d.subscriptions.length === 0 && d.bookings.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t("لا توجد اشتراكات أو حجوزات قادمة.", "No subscriptions or upcoming bookings.")}</p>}
        {d.subscriptions.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-3 p-3">
            <span className="font-bold">{s.planName}</span>
            <span className="text-sm text-muted-foreground">{dateShort(s.startsAt)} – {dateShort(s.endsAt)}</span>
            <span className="ms-auto flex items-center gap-2">
              <SubStatus s={s.status} />
              {s.amountDue > 0 && (
                <Button size="sm" onClick={() => setCashFor({ target: { subscriptionId: s.id }, label: `${name} · ${s.planName}`, amountDue: s.amountDue })}>
                  {t(`استلم ${money(s.amountDue)}`, `Take ${money(s.amountDue)}`)}
                </Button>
              )}
            </span>
          </div>
        ))}
        {d.bookings.map((b) => (
          <div key={b.id} className="flex flex-wrap items-center gap-3 p-3">
            <span className="font-bold">{b.spaceName}</span>
            <span className="text-sm text-muted-foreground">
              {dateShort(b.startsAt)}{b.kind === "room" && <span dir="ltr"> · {time(b.startsAt)}–{time(b.endsAt)}</span>}
            </span>
            <span className="ms-auto flex items-center gap-2">
              <BookingStatus s={b.status} />
              {b.status === "pending_payment" && b.paymentMethod === "cash" && b.amountDue > 0 && (
                <Button size="sm" onClick={() => setCashFor({ target: { bookingId: b.id }, label: `${name} · ${b.spaceName}`, amountDue: b.amountDue })}>
                  {t(`استلم ${money(b.amountDue)}`, `Take ${money(b.amountDue)}`)}
                </Button>
              )}
            </span>
          </div>
        ))}
      </div>

      {cashFor && (
        <CashDialog key={JSON.stringify(cashFor.target)} open onOpenChange={(o) => !o && setCashFor(null)} target={cashFor.target}
          label={cashFor.label} amountDue={cashFor.amountDue} onPaid={load} />
      )}
    </div>
  );
}
