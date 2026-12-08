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
import { dateShort, time } from "@/lib/format";
import { ReasonDialog } from "../../reception/reason-dialog";
import { PersonPhoto } from "../../reception/person";
import { AdminTitle } from "../admin-shell";

type Strike = {
  id: string; userId: string; user: { id: string; name: string; photoKey: string | null }; accessEventAt: string | null; level: "warning" | "suspension" | "termination"; note: string | null; createdBy: string | null; createdAt: string;
  confirmedAt: string | null; dismissedAt: string | null;
};
const LEVEL = { warning: "إنذار", suspension: "إيقاف مؤقت", termination: "إنهاء الاشتراك" } as const;

export function StrikesAdmin() {
  const [status, setStatus] = useState("pending");
  const { data, reload } = useLoad<Strike[]>(`/admin/strikes?status=${status}`);
  const [confirming, setConfirming] = useState<Strike | null>(null);
  const [dismissing, setDismissing] = useState<Strike | null>(null);
  const [pending, setPending] = useState(false);

  async function confirm() {
    if (!confirming) return;
    setPending(true);
    try {
      const r = await api<{ effect: Strike["level"]; suspendedUntil?: string }>(`/admin/strikes/${confirming.id}/confirm`, { method: "POST" });
      toast.success(`طُبّق: ${LEVEL[r.effect]}${r.suspendedUntil ? ` حتى ${dateShort(r.suspendedUntil)}` : ""}.`);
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
      <AdminTitle title="الإنذارات" description="تأكيد البلاغ يطبّق أثره حسب عدد الإنذارات المؤكدة السابقة."
        action={
          <ToggleGroup variant="outline" value={[status]} onValueChange={(v) => v[0] && setStatus(v[0])}>
            <ToggleGroupItem value="pending">بانتظارك</ToggleGroupItem>
            <ToggleGroupItem value="confirmed">مؤكدة</ToggleGroupItem>
            <ToggleGroupItem value="dismissed">مرفوضة</ToggleGroupItem>
          </ToggleGroup>
        } />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {!data ? <Skeleton className="h-40" /> : data.length === 0 ? <p className="py-6 text-muted-foreground">لا شيء هنا.</p> : data.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 py-3">
              <PersonPhoto name={s.user.name} photoKey={s.user.photoKey} />
              <span className="font-bold">{s.user.name}</span>
              <Badge variant={s.level === "warning" ? "secondary" : "destructive"}>{LEVEL[s.level]}</Badge>
              <span className="text-sm text-muted-foreground">{s.accessEventAt ? `عند دخول ${dateShort(s.accessEventAt)} ${time(s.accessEventAt)}` : `${dateShort(s.createdAt)} ${time(s.createdAt)}`}{s.createdBy ? "" : " · تلقائي"}</span>
              {s.note && <span className="text-sm">«{s.note}»</span>}
              {status === "pending" && (
                <span className="ms-auto flex gap-2">
                  <Button size="sm" variant="destructive" onClick={() => setConfirming(s)}>أكّد</Button>
                  <Button size="sm" variant="outline" onClick={() => setDismissing(s)}>ارفض</Button>
                </span>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <Dialog open={confirming !== null} onOpenChange={(o) => !o && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تأكيد {confirming && LEVEL[confirming.level]} على {confirming?.user.name}؟</DialogTitle>
            <DialogDescription>
              {confirming?.level === "warning" ? "يُسجّل إنذار في حسابه." : confirming?.level === "suspension"
                ? "يُوقف الحساب للمدة المحددة في الإعدادات وتُلغى حجوزاته في تلك المدة." : "يُنهى اشتراكه وتُلغى حجوزاته القادمة."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>تراجع</Button>
            <Button variant="destructive" onClick={confirm} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}أكّد</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReasonDialog open={dismissing !== null} onOpenChange={(o) => !o && setDismissing(null)} title="رفض البلاغ" label="سبب الرفض" confirm="ارفض"
        onConfirm={async (note) => {
          await api(`/admin/strikes/${dismissing!.id}/dismiss`, { body: { note } });
          toast.success("رُفض البلاغ.");
          reload();
        }} />
    </>
  );
}
