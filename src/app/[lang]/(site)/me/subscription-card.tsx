"use client";
import { useEffect, useState } from "react";
import { PayPanel } from "@/components/pay-panel";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { api } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import type { Subscription } from "@/lib/types";
import { SubStatus } from "./status";

type Quota = { quota: number; used: number; left: number };
type Balance = { printPages: Quota; roomMinutes: Quota; periodEndsAt: string };

function Meter({ label, q, unit }: { label: string; q: Quota; unit: string }) {
  const t = useT();
  if (q.quota === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between text-sm"><span>{label}</span><span className="text-muted-foreground">{t(`متبقٍ ${q.left} من ${q.quota} ${unit}`, `${q.left} of ${q.quota} ${unit} left`)}</span></div>
      <Progress value={(q.left / q.quota) * 100} aria-label={label} />
    </div>
  );
}

export function SubscriptionCard({ sub, onChange }: { sub: Subscription; onChange: () => void }) {
  const t = useT();
  const { dateShort } = useFormat();
  const [balance, setBalance] = useState<Balance | null>(null);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    if (sub.status === "active") api<Balance>(`/subscriptions/${sub.id}/balance`).then(setBalance, () => {});
  }, [sub.id, sub.status]);

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-lg">{sub.planName}</CardTitle>
        <CardDescription>{t(`من ${dateShort(sub.startsAt)} إلى ${dateShort(sub.endsAt)}`, `${dateShort(sub.startsAt)} to ${dateShort(sub.endsAt)}`)}</CardDescription>
        <CardAction><SubStatus s={sub.status} /></CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {balance && (
          <>
            <Meter label={t("دقائق القاعات", "Meeting room minutes")} q={balance.roomMinutes} unit={t("دقيقة", "min")} />
            <Meter label={t("صفحات الطباعة", "Print pages")} q={balance.printPages} unit={t("صفحة", "pages")} />
          </>
        )}
        {sub.status === "pending_payment" && (
          <>
            <p className="text-sm text-muted-foreground">{t("يُفعّل الاشتراك بعد الدفع. يمكنك الدفع الآن أو نقدًا في الاستقبال.", "The subscription starts once you pay. Pay now, or in cash at reception.")}</p>
            <Button onClick={() => setPaying(true)}>{t("ادفع الآن", "Pay now")}</Button>
            <Dialog open={paying} onOpenChange={setPaying}>
              <DialogContent>
                <DialogHeader><DialogTitle>{t(`دفع اشتراك ${sub.planName}`, `Pay for ${sub.planName}`)}</DialogTitle></DialogHeader>
                <PayPanel target={{ subscriptionId: sub.id }} amount={sub.pricePaid} onPaid={() => { setPaying(false); onChange(); }} />
              </DialogContent>
            </Dialog>
          </>
        )}
      </CardContent>
    </Card>
  );
}
