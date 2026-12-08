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
import { money } from "@/lib/format";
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
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);

  return (
    <>
      <AdminTitle title="الخطط والأسعار" description="ما يراه المشتركون في صفحة الخطط. الخطة المخفية لا تُباع لكن اشتراكاتها القائمة تستمر."
        action={<Button onClick={() => setEditing({ id: null, draft: BLANK })}><PlusIcon data-icon="inline-start" />خطة جديدة</Button>} />
      <Card>
        <CardContent className="flex flex-col divide-y">
          {!plans ? <Skeleton className="h-40" /> : plans.length === 0 ? <p className="py-6 text-muted-foreground">لا توجد خطط بعد.</p> : plans.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="font-bold">{p.name}</span>
              <Badge variant="secondary">{p.kind === "daily" ? "يومية" : `${p.durationDays} يومًا`}</Badge>
              {!p.active && <Badge variant="outline">مخفية</Badge>}
              <span className="text-sm text-muted-foreground">
                {[p.internetMbps && `${p.internetMbps} ميغابت`, p.roomMinutesQuota && `${p.roomMinutesQuota} دقيقة قاعات`, p.printPagesQuota && `${p.printPagesQuota} صفحة`,
                  p.includesDesk && "مكتب ثابت", p.includesLocker && "خزانة"].filter(Boolean).join(" · ")}
              </span>
              <span className="ms-auto font-bold">{money(p.price)}</span>
              <Button size="icon" variant="ghost" aria-label={`عدّل ${p.name}`} onClick={() => { const { id, ...draft } = p; setEditing({ id, draft }); }}><PencilIcon /></Button>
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
      toast.success("حُفظت الخطة.");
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
        <DialogHeader><DialogTitle>{id ? `تعديل ${draft.name}` : "خطة جديدة"}</DialogTitle></DialogHeader>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="p-name">الاسم</FieldLabel>
            <Input id="p-name" value={d.name} onChange={(e) => set("name")(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel>النوع</FieldLabel>
            <Select value={d.kind} disabled={!!id} onValueChange={(v) => setD((x) => ({ ...x, kind: v as Draft["kind"], durationDays: v === "daily" ? 1 : x.durationDays }))}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectGroup><SelectItem value="daily">يومية</SelectItem><SelectItem value="monthly">لمدة أيام</SelectItem></SelectGroup></SelectContent>
            </Select>
          </Field>
          <NumField id="p-days" label="المدة (أيام)" value={d.durationDays} onChange={(v) => set("durationDays")(v ?? 1)} min={1} />
          <NumField id="p-price" label="السعر (د.ل)" value={d.price} onChange={(v) => set("price")(v ?? 0)} step={0.5} />
          <NumField id="p-net" label="سرعة الإنترنت (ميغابت)" value={d.internetMbps} onChange={set("internetMbps")} nullable hint="فارغ = لا يُذكر" />
          <NumField id="p-dev" label="عدد الأجهزة" value={d.maxDevices} onChange={set("maxDevices")} nullable hint="فارغ = بلا حد" />
          <NumField id="p-print" label="صفحات الطباعة" value={d.printPagesQuota} onChange={(v) => set("printPagesQuota")(v ?? 0)} />
          <NumField id="p-room" label="دقائق القاعات" value={d.roomMinutesQuota} onChange={(v) => set("roomMinutesQuota")(v ?? 0)} />
          <NumField id="p-desk" label="سعر إضافة مكتب ثابت" value={d.deskAddonPrice} onChange={set("deskAddonPrice")} nullable step={0.5} hint="فارغ = لا تُعرض الإضافة" />
          <div className="flex flex-col gap-3 sm:col-span-2">
            <CheckField id="p-incdesk" label="تشمل مكتبًا ثابتًا" checked={d.includesDesk} onChange={(v) => setD((x) => ({ ...x, includesDesk: v, deskAddonPrice: v ? null : x.deskAddonPrice }))} />
            <CheckField id="p-locker" label="تشمل خزانة" checked={d.includesLocker} onChange={set("includesLocker")} />
            <CheckField id="p-active" label="ظاهرة للبيع" checked={d.active} onChange={set("active")} />
          </div>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>تراجع</Button>
          <Button onClick={save} disabled={pending || !d.name.trim()}>{pending && <Spinner data-icon="inline-start" />}احفظ</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
