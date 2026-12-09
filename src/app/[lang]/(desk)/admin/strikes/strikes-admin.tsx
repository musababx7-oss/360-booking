"use client";
// Account-sharing reports: the manager confirms (the effect applies) or dismisses each one.
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useLoad } from "@/components/use-load";
import { api, errorText } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import { ReasonDialog } from "../../reception/reason-dialog";
import { PersonPhoto } from "../../reception/person";
import { AdminTitle } from "../admin-shell";

type Strike = {
  id: string; userId: string; user: { id: string; name: string; photoKey: string | null }; accessEventAt: string | null; level: "warning" | "suspension" | "termination"; note: string | null; createdBy: string | null; createdAt: string;
  confirmedAt: string | null; dismissedAt: string | null;
};
const LEVEL = { warning: { ar: "إنذار", en: "Warning" }, suspension: { ar: "إيقاف مؤقت", en: "Suspension" }, termination: { ar: "إنهاء الاشتراك", en: "Termination" } } as const;

export function StrikesAdmin() {
  const [status, setStatus] = useState("pending");
  const t = useT();
  const { dateShort, time } = useFormat();
  const level = (l: Strike["level"]) => t(LEVEL[l].ar, LEVEL[l].en);
  const { data, reload } = useLoad<Strike[]>(`/admin/strikes?status=${status}`);
  const [confirming, setConfirming] = useState<Strike | null>(null);
  const [dismissing, setDismissing] = useState<Strike | null>(null);
  const [pending, setPending] = useState(false);

  async function confirm() {
    if (!confirming) return;
    setPending(true);
    try {
      const r = await api<{ effect: Strike["level"]; suspendedUntil?: string }>(`/admin/strikes/${confirming.id}/confirm`, { method: "POST" });
      toast.success(t(`طُبّق: ${LEVEL[r.effect].ar}${r.suspendedUntil ? ` حتى ${dateShort(r.suspendedUntil)}` : ""}.`,
        `Applied: ${LEVEL[r.effect].en}${r.suspendedUntil ? ` until ${dateShort(r.suspendedUntil)}` : ""}.`));
      setConfirming(null);
      reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <AdminTitle title={t("الإنذارات", "Strikes")} description={t("تأكيد البلاغ يطبّق أثره حسب عدد الإنذارات المؤكدة السابقة.", "Confirming a report applies its effect based on how many strikes were confirmed before.")}
        action={
          <ToggleGroup variant="outline" value={[status]} onValueChange={(v) => v[0] && setStatus(v[0])}>
            <ToggleGroupItem value="pending">{t("بانتظارك", "Waiting for you")}</ToggleGroupItem>
            <ToggleGroupItem value="confirmed">{t("مؤكدة", "Confirmed")}</ToggleGroupItem>
            <ToggleGroupItem value="dismissed">{t("مرفوضة", "Dismissed")}</ToggleGroupItem>
          </ToggleGroup>
        } />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {!data ? <Skeleton className="h-40" /> : data.length === 0 ? <p className="py-6 text-muted-foreground">{t("لا شيء هنا.", "Nothing here.")}</p> : data.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 py-3">
              <PersonPhoto name={s.user.name} photoKey={s.user.photoKey} />
              <span className="font-bold">{s.user.name}</span>
              <Badge variant={s.level === "warning" ? "secondary" : "destructive"}>{level(s.level)}</Badge>
              <span className="text-sm text-muted-foreground">{s.accessEventAt ? t(`عند دخول ${dateShort(s.accessEventAt)} ${time(s.accessEventAt)}`, `At entry ${dateShort(s.accessEventAt)} ${time(s.accessEventAt)}`) : `${dateShort(s.createdAt)} ${time(s.createdAt)}`}{s.createdBy ? "" : t(" · تلقائي", " · automatic")}</span>
              {s.note && <span className="text-sm">«{s.note}»</span>}
              {status === "pending" && (
                <span className="ms-auto flex gap-2">
                  <Button size="sm" variant="destructive" onClick={() => setConfirming(s)}>{t("أكّد", "Confirm")}</Button>
                  <Button size="sm" variant="outline" onClick={() => setDismissing(s)}>{t("ارفض", "Dismiss")}</Button>
                </span>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <Dialog open={confirming !== null} onOpenChange={(o) => !o && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirming && t(`تأكيد ${LEVEL[confirming.level].ar} على ${confirming.user.name}؟`, `Confirm ${LEVEL[confirming.level].en.toLowerCase()} for ${confirming.user.name}?`)}</DialogTitle>
            <DialogDescription>
              {confirming?.level === "warning" ? t("يُسجّل إنذار في حسابه.", "A warning is added to their account.") : confirming?.level === "suspension"
                ? t("يُوقف الحساب للمدة المحددة في الإعدادات وتُلغى حجوزاته في تلك المدة.", "The account is suspended for the length set in settings, and its bookings in that time are cancelled.") : t("يُنهى اشتراكه وتُلغى حجوزاته القادمة.", "Their subscription ends and their upcoming bookings are cancelled.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>{t("تراجع", "Cancel")}</Button>
            <Button variant="destructive" onClick={confirm} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}{t("أكّد", "Confirm")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReasonDialog open={dismissing !== null} onOpenChange={(o) => !o && setDismissing(null)} title={t("رفض البلاغ", "Dismiss report")} label={t("سبب الرفض", "Reason for dismissing")} confirm={t("ارفض", "Dismiss")}
        onConfirm={async (note) => {
          await api(`/admin/strikes/${dismissing!.id}/dismiss`, { body: { note } });
          toast.success(t("رُفض البلاغ.", "Report dismissed."));
          reload();
        }} />
    </>
  );
}
