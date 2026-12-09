"use client";
import { useState } from "react";
import { DoorOpenIcon, ArmchairIcon } from "lucide-react";
import { toast } from "sonner";
import { PayPanel } from "@/components/pay-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { api, errorText } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import type { Booking } from "@/lib/types";
import { BookingStatus } from "./status";

type CancelResult = { booking: Booking; refundDue?: number; creditAdded?: number };

function When({ b }: { b: Booking }) {
  const { dateLong, time } = useFormat();
  return (
    <span>
      {dateLong(b.startsAt)}
      {b.kind === "room" && <> · <span dir="ltr">{time(b.startsAt)}–{time(b.endsAt)}</span></>}
    </span>
  );
}

export function BookingCard({ booking: b, onChange, compact }: { booking: Booking; onChange: () => void; compact?: boolean }) {
  const t = useT();
  const { money, time } = useFormat();
  const [dialog, setDialog] = useState<"pay" | "cancel" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = b.kind === "room" ? DoorOpenIcon : ArmchairIcon;
  const [openedAt] = useState(() => Date.now());
  const started = new Date(b.startsAt).getTime() <= openedAt;
  const canCancel = (b.status === "pending_payment" || b.status === "confirmed") && !started;
  const owesOnline = b.status === "pending_payment" && b.paymentMethod === "online";

  async function cancel() {
    setPending(true);
    setError(null);
    try {
      const r = await api<CancelResult>(`/bookings/${b.id}`, { method: "PATCH", body: { action: "cancel" } });
      toast.success(r.creditAdded
        ? t(`أُلغي الحجز وأُضيف ${money(r.creditAdded)} إلى رصيدك.`, `Booking cancelled. ${money(r.creditAdded)} was added to your credit.`)
        : t("أُلغي الحجز.", "Booking cancelled."));
      setDialog(null);
      onChange();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }

  const line = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Icon className="size-5 text-primary" aria-hidden />
      <span className="font-bold">{b.spaceName}</span>
      <span className="text-muted-foreground"><When b={b} /></span>
      <BookingStatus s={b.status} />
    </div>
  );
  if (compact) return <div className="py-3">{line}</div>;

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        {line}
        {b.status === "pending_payment" && b.paymentMethod === "cash" && (
          <p className="text-sm text-muted-foreground">{t(`ادفع ${money(b.amountDue)} نقدًا في الاستقبال قبل ${time(b.payBy ?? b.startsAt)}.`, `Pay ${money(b.amountDue)} in cash at reception before ${time(b.payBy ?? b.startsAt)}.`)}</p>
        )}
        {(owesOnline || canCancel) && (
          <div className="flex flex-wrap gap-2">
            {owesOnline && <Button size="sm" onClick={() => setDialog("pay")}>{t(`ادفع ${money(b.amountDue)}`, `Pay ${money(b.amountDue)}`)}</Button>}
            {canCancel && <Button size="sm" variant="ghost" onClick={() => setDialog("cancel")}>{t("إلغاء الحجز", "Cancel booking")}</Button>}
          </div>
        )}
      </CardContent>

      <Dialog open={dialog === "pay"} onOpenChange={(o) => setDialog(o ? "pay" : null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t(`دفع حجز ${b.spaceName}`, `Pay for ${b.spaceName}`)}</DialogTitle></DialogHeader>
          <PayPanel target={{ bookingId: b.id }} amount={b.amountDue} payBy={b.payBy} cashAllowed={false} onPaid={() => { setDialog(null); onChange(); }} />
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "cancel"} onOpenChange={(o) => setDialog(o ? "cancel" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("إلغاء الحجز؟", "Cancel this booking?")}</DialogTitle>
            <DialogDescription>{b.spaceName} — <When b={b} />. {t("إن كنت دفعت، يُعاد المبلغ إلى رصيدك في الحساب.", "If you paid, the amount goes back to your account credit.")}</DialogDescription>
          </DialogHeader>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t("تراجع", "Keep it")}</Button>
            <Button variant="destructive" onClick={cancel} disabled={pending}>
              {pending && <Spinner data-icon="inline-start" />}
              {t("ألغِ الحجز", "Cancel booking")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
