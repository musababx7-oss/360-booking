"use client";
// Visits of a day; manual, offline and unusual ones wait for the manager's review.
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useLoad } from "@/components/use-load";
import { api } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import { ReasonDialog } from "../../reception/reason-dialog";
import { useToday } from "@/components/use-today";
import { AdminTitle } from "../admin-shell";

type Visit = {
  visitId: string; user: { id: string; name: string }; checkinAt: string; checkoutAt: string | null; checkoutType: string | null;
  needsReview: boolean; reviewReason: string | null; reviewedAt: string | null;
};
const CHECKOUT: Record<string, { ar: string; en: string }> = {
  tap: { ar: "بالبطاقة", en: "by pass" }, staff: { ar: "بالاستقبال", en: "by reception" }, auto: { ar: "تلقائي", en: "automatic" },
};

export function VisitsAdmin() {
  // The date starts as today in the browser; while the page is prerendered there is no date yet.
  const today = useToday();
  const t = useT();
  const { time } = useFormat();
  const [pickedDate, setDate] = useState<string | null>(null);
  const date = pickedDate ?? today ?? "";
  const [only, setOnly] = useState("review");
  const { data, reload } = useLoad<Visit[]>(date ? `/admin/visits?date=${date}${only === "review" ? "&needsReview=true" : ""}` : null);
  const [reviewing, setReviewing] = useState<Visit | null>(null);

  return (
    <>
      <AdminTitle title={t("مراجعة الزيارات", "Visit review")} description={t("الدخول اليدوي ودون اتصال وما خالف القواعد يُعلَّم للمراجعة.", "Manual and offline check-ins, and anything that broke the rules, are flagged for review.")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup variant="outline" value={[only]} onValueChange={(v) => v[0] && setOnly(v[0])}>
              <ToggleGroupItem value="review">{t("للمراجعة", "To review")}</ToggleGroupItem>
              <ToggleGroupItem value="all">{t("الكل", "All")}</ToggleGroupItem>
            </ToggleGroup>
            <Input type="date" dir="ltr" className="w-44" value={date} max={today ?? undefined} onChange={(e) => setDate(e.target.value)} aria-label={t("اليوم", "Day")} />
          </div>
        } />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {!data ? <Skeleton className="h-40" /> : data.length === 0 ? <p className="py-6 text-muted-foreground">{t("لا شيء هنا.", "Nothing here.")}</p> : data.map((v) => (
            <div key={v.visitId} className="flex flex-wrap items-center gap-3 py-3">
              <span className="font-bold">{v.user.name}</span>
              <span className="text-sm text-muted-foreground" dir="ltr">{time(v.checkinAt)} → {v.checkoutAt ? time(v.checkoutAt) : "…"}</span>
              {v.checkoutType && <Badge variant="outline">{CHECKOUT[v.checkoutType] ? t(`خروج ${CHECKOUT[v.checkoutType].ar}`, `Checked out ${CHECKOUT[v.checkoutType].en}`) : t(`خروج ${v.checkoutType}`, `Checked out: ${v.checkoutType}`)}</Badge>}
              {v.needsReview && v.reviewReason && <span className="text-sm">{v.reviewReason}</span>}
              <span className="ms-auto">
                {v.needsReview && !v.reviewedAt ? <Button size="sm" onClick={() => setReviewing(v)}>{t("راجعتها", "Mark reviewed")}</Button>
                  : v.reviewedAt ? <Badge variant="secondary">{t("رُوجعت", "Reviewed")}</Badge> : null}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
      <ReasonDialog open={reviewing !== null} onOpenChange={(o) => !o && setReviewing(null)} title={t(`مراجعة زيارة ${reviewing?.user.name ?? ""}`, `Review visit: ${reviewing?.user.name ?? ""}`)}
        description={reviewing?.reviewReason ?? undefined} label={t("ملاحظتك", "Your note")} confirm={t("سجّل المراجعة", "Save review")}
        onConfirm={async (note) => {
          await api(`/admin/visits/${reviewing!.visitId}/review`, { body: { note } });
          toast.success(t("سُجّلت المراجعة.", "Review saved."));
          reload();
        }} />
    </>
  );
}
