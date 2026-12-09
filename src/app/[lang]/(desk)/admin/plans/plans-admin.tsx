"use client";
// Plans and their prices. A plan in use is hidden (inactive), never deleted.
import { useState } from "react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useLoad } from "@/components/use-load";
import { api } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import type { Plan } from "@/lib/types";
import { AdminTitle } from "../admin-shell";
import { CheckField, NumField, fullError } from "../form-bits";

type Draft = Omit<Plan, "id">;
const BLANK: Draft = {
  name: "", kind: "monthly", price: 0, durationDays: 30, internetMbps: null, maxDevices: null, printPagesQuota: 0, roomMinutesQuota: 0,
  includesLocker: false, includesDesk: false, deskAddonPrice: null, active: true,
};

export function PlansAdmin() {
  const { data: plans, reload } = useLoad<Plan[]>("/admin/plans");
  const t = useT();
  const { money } = useFormat();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);

  return (
    <>
      <AdminTitle title={t("الخطط والأسعار", "Plans and prices")} description={t("ما يراه المشتركون في صفحة الخطط. الخطة المخفية لا تُباع لكن اشتراكاتها القائمة تستمر.", "What members see on the plans page. A hidden plan is not sold, but its current subscriptions carry on.")}
        action={<Button onClick={() => setEditing({ id: null, draft: BLANK })}><PlusIcon data-icon="inline-start" />{t("خطة جديدة", "New plan")}</Button>} />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {!plans ? <Skeleton className="h-40" /> : plans.length === 0 ? <p className="py-6 text-muted-foreground">{t("لا توجد خطط بعد.", "No plans yet.")}</p> : plans.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="font-bold">{p.name}</span>
              <Badge variant="secondary">{p.kind === "daily" ? t("يومية", "Daily") : t(`${p.durationDays} يومًا`, `${p.durationDays} day${p.durationDays === 1 ? "" : "s"}`)}</Badge>
              {!p.active && <Badge variant="outline">{t("مخفية", "Hidden")}</Badge>}
              <span className="text-sm text-muted-foreground">
                {[p.internetMbps && t(`${p.internetMbps} ميغابت`, `${p.internetMbps} Mbps`), p.roomMinutesQuota && t(`${p.roomMinutesQuota} دقيقة قاعات`, `${p.roomMinutesQuota} room minutes`), p.printPagesQuota && t(`${p.printPagesQuota} صفحة`, `${p.printPagesQuota} pages`),
                  p.includesDesk && t("مكتب ثابت", "Fixed desk"), p.includesLocker && t("خزانة", "Locker")].filter(Boolean).join(" · ")}
              </span>
              <span className="ms-auto font-bold">{money(p.price)}</span>
              <Button size="icon" variant="ghost" aria-label={t(`عدّل ${p.name}`, `Edit ${p.name}`)} onClick={() => { const { id, ...draft } = p; setEditing({ id, draft }); }}><PencilIcon /></Button>
            </div>
          ))}
        </CardContent>
      </Card>
      {editing && <PlanDialog key={editing.id ?? "new"} {...editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

function PlanDialog({ id, draft, onClose, onSaved }: { id: string | null; draft: Draft; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(draft);
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function save() {
    setPending(true);
    setError(null);
    try {
      const { kind, ...rest } = d;
      if (id) await api(`/admin/plans/${id}`, { method: "PATCH", body: rest });
      else await api("/admin/plans", { body: { ...d, kind, durationDays: kind === "daily" ? 1 : d.durationDays } });
      toast.success(t("حُفظت الخطة.", "Plan saved."));
      onSaved();
      onClose();
    } catch (e) {
      setError(fullError(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{id ? t(`تعديل ${draft.name}`, `Edit ${draft.name}`) : t("خطة جديدة", "New plan")}</DialogTitle></DialogHeader>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="p-name">{t("الاسم", "Name")}</FieldLabel>
            <Input id="p-name" value={d.name} onChange={(e) => set("name")(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel>{t("النوع", "Type")}</FieldLabel>
            <Select value={d.kind} disabled={!!id} onValueChange={(v) => setD((x) => ({ ...x, kind: v as Draft["kind"], durationDays: v === "daily" ? 1 : x.durationDays }))}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectGroup><SelectItem value="daily">{t("يومية", "Daily")}</SelectItem><SelectItem value="monthly">{t("لمدة أيام", "For a number of days")}</SelectItem></SelectGroup></SelectContent>
            </Select>
          </Field>
          <NumField id="p-days" label={t("المدة (أيام)", "Length (days)")} value={d.durationDays} onChange={(v) => set("durationDays")(v ?? 1)} min={1} />
          <NumField id="p-price" label={t("السعر (د.ل)", "Price (LYD)")} value={d.price} onChange={(v) => set("price")(v ?? 0)} step={0.5} />
          <NumField id="p-net" label={t("سرعة الإنترنت (ميغابت)", "Internet speed (Mbps)")} value={d.internetMbps} onChange={set("internetMbps")} nullable hint={t("فارغ = لا يُذكر", "Empty = not shown")} />
          <NumField id="p-dev" label={t("عدد الأجهزة", "Number of devices")} value={d.maxDevices} onChange={set("maxDevices")} nullable hint={t("فارغ = بلا حد", "Empty = no limit")} />
          <NumField id="p-print" label={t("صفحات الطباعة", "Print pages")} value={d.printPagesQuota} onChange={(v) => set("printPagesQuota")(v ?? 0)} />
          <NumField id="p-room" label={t("دقائق القاعات", "Meeting room minutes")} value={d.roomMinutesQuota} onChange={(v) => set("roomMinutesQuota")(v ?? 0)} />
          <NumField id="p-desk" label={t("سعر إضافة مكتب ثابت", "Fixed desk add-on price")} value={d.deskAddonPrice} onChange={set("deskAddonPrice")} nullable step={0.5} hint={t("فارغ = لا تُعرض الإضافة", "Empty = add-on not offered")} />
          <div className="flex flex-col gap-3 sm:col-span-2">
            <CheckField id="p-incdesk" label={t("تشمل مكتبًا ثابتًا", "Includes a fixed desk")} checked={d.includesDesk} onChange={(v) => setD((x) => ({ ...x, includesDesk: v, deskAddonPrice: v ? null : x.deskAddonPrice }))} />
            <CheckField id="p-locker" label={t("تشمل خزانة", "Includes a locker")} checked={d.includesLocker} onChange={set("includesLocker")} />
            <CheckField id="p-active" label={t("ظاهرة للبيع", "On sale")} checked={d.active} onChange={set("active")} />
          </div>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("تراجع", "Cancel")}</Button>
          <Button onClick={save} disabled={pending || !d.name.trim()}>{pending && <Spinner data-icon="inline-start" />}{t("احفظ", "Save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
