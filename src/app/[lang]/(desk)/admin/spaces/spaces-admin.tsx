"use client";
// Seats, desks and meeting rooms. A room carries its own booking rules and hourly price.
import { useState } from "react";
import { ArmchairIcon, DoorOpenIcon, MonitorIcon, PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useLoad } from "@/components/use-load";
import { api } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import type { Space } from "@/lib/types";
import { AdminTitle } from "../admin-shell";
import { NumField, fullError } from "../form-bits";

const KINDS = {
  seat: { ar: "المقاعد المشتركة", en: "Shared seats", icon: ArmchairIcon },
  desk: { ar: "المكاتب الثابتة", en: "Fixed desks", icon: MonitorIcon },
  room: { ar: "قاعات الاجتماعات", en: "Meeting rooms", icon: DoorOpenIcon },
} as const;
const STATUS = { active: { ar: "متاح", en: "Available" }, maintenance: { ar: "صيانة", en: "Maintenance" }, removed: { ar: "أُزيل", en: "Removed" } } as const;
type Draft = Omit<Space, "id">;
const blank = (kind: Space["kind"]): Draft => ({
  kind, name: "", capacity: kind === "room" ? 6 : 1, status: "active",
  slotMinutes: kind === "room" ? 30 : null, minMinutes: kind === "room" ? 60 : null, maxMinutes: kind === "room" ? 240 : null,
  dailyCapMinutes: kind === "room" ? 240 : null, hourlyPrice: kind === "room" ? 0 : null,
});

export function SpacesAdmin() {
  const { data: spaces, reload } = useLoad<Space[]>("/admin/spaces");
  const t = useT();
  const { money } = useFormat();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);

  return (
    <>
      <AdminTitle title={t("المقاعد والقاعات", "Seats and rooms")} description={t("المساحة في الصيانة لا تُحجز، والمزالة تبقى في السجلات.", "A space under maintenance can't be booked. A removed one stays in the records.")} />
      <div className="flex flex-col gap-6">
        {(Object.keys(KINDS) as Space["kind"][]).map((kind) => {
          const { ar, en, icon: Icon } = KINDS[kind];
          const list = spaces?.filter((s) => s.kind === kind) ?? [];
          return (
            <Card key={kind}>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2"><Icon className="size-5 text-primary" aria-hidden />{t(ar, en)}
                  {spaces && <Badge variant="secondary">{t(`${list.filter((s) => s.status === "active").length} متاح`, `${list.filter((s) => s.status === "active").length} available`)}</Badge>}
                </CardTitle>
                <Button size="sm" variant="outline" onClick={() => setEditing({ id: null, draft: blank(kind) })}><PlusIcon data-icon="inline-start" />{t("أضف", "Add")}</Button>
              </CardHeader>
              <CardContent className={kind === "room" ? "flex flex-col divide-y" : "flex flex-wrap gap-2"}>
                {!spaces ? <Skeleton className="h-16 w-full" /> : list.length === 0 ? <p className="text-sm text-muted-foreground">{t("لا يوجد.", "None yet.")}</p> : list.map((s) => kind === "room" ? (
                  <div key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="font-bold">{s.name}</span>
                    {s.status !== "active" && <Badge variant="outline">{t(STATUS[s.status].ar, STATUS[s.status].en)}</Badge>}
                    <span className="text-sm text-muted-foreground">
                      {t(`حتى ${s.capacity} أشخاص · فترات ${s.slotMinutes} د · من ${s.minMinutes} إلى ${s.maxMinutes} د · حد يومي ${s.dailyCapMinutes} د`,
                        `Up to ${s.capacity} people · ${s.slotMinutes}-min slots · ${s.minMinutes} to ${s.maxMinutes} min · ${s.dailyCapMinutes} min a day per person`)}
                    </span>
                    <span className="ms-auto font-bold">{t(`${money(s.hourlyPrice ?? 0)}/ساعة`, `${money(s.hourlyPrice ?? 0)}/hour`)}</span>
                    <Button size="icon" variant="ghost" aria-label={t(`عدّل ${s.name}`, `Edit ${s.name}`)} onClick={() => { const { id, ...draft } = s; setEditing({ id, draft }); }}><PencilIcon /></Button>
                  </div>
                ) : (
                  <button key={s.id} type="button" onClick={() => { const { id, ...draft } = s; setEditing({ id, draft }); }}
                    className={`rounded-full border px-3 py-1 text-sm hover:bg-tint ${s.status !== "active" ? "border-dashed text-muted-foreground line-through" : ""}`}
                    aria-label={t(`${s.name}، ${STATUS[s.status].ar}`, `${s.name}, ${STATUS[s.status].en}`)}>
                    {s.name}
                  </button>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
      {editing && <SpaceDialog key={editing.id ?? "new"} {...editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

function SpaceDialog({ id, draft, onClose, onSaved }: { id: string | null; draft: Draft; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(draft);
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const room = d.kind === "room";
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function save() {
    setPending(true);
    setError(null);
    const rules = room ? { capacity: d.capacity, slotMinutes: d.slotMinutes, minMinutes: d.minMinutes, maxMinutes: d.maxMinutes, dailyCapMinutes: d.dailyCapMinutes, hourlyPrice: d.hourlyPrice } : {};
    try {
      if (id) await api(`/admin/spaces/${id}`, { method: "PATCH", body: { name: d.name, status: d.status, ...rules } });
      else await api("/admin/spaces", { body: { kind: d.kind, name: d.name, ...rules } });
      toast.success(t("حُفظ.", "Saved."));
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
        <DialogHeader><DialogTitle>{id ? t(`تعديل ${draft.name}`, `Edit ${draft.name}`) : t(`إضافة إلى ${KINDS[d.kind].ar}`, `Add to ${KINDS[d.kind].en.toLowerCase()}`)}</DialogTitle></DialogHeader>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="s-name">{t("الاسم", "Name")}</FieldLabel>
            <Input id="s-name" value={d.name} onChange={(e) => set("name")(e.target.value)} />
          </Field>
          {id && (
            <Field>
              <FieldLabel>{t("الحالة", "Status")}</FieldLabel>
              <Select value={d.status} onValueChange={(v) => set("status")(v as Draft["status"])}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectGroup>{(Object.keys(STATUS) as Draft["status"][]).map((k) => <SelectItem key={k} value={k}>{t(STATUS[k].ar, STATUS[k].en)}</SelectItem>)}</SelectGroup></SelectContent>
              </Select>
            </Field>
          )}
          {room && (
            <>
              <NumField id="s-cap" label={t("السعة (أشخاص)", "Capacity (people)")} value={d.capacity} onChange={(v) => set("capacity")(v ?? 1)} min={1} />
              <NumField id="s-price" label={t("سعر الساعة (د.ل)", "Price per hour (LYD)")} value={d.hourlyPrice} onChange={(v) => set("hourlyPrice")(v ?? 0)} step={0.5} />
              <Field>
                <FieldLabel>{t("طول الفترة", "Slot length")}</FieldLabel>
                <ToggleGroup variant="outline" value={[String(d.slotMinutes)]} onValueChange={(v) => v[0] && set("slotMinutes")(Number(v[0]))}>
                  <ToggleGroupItem value="30">{t("30 دقيقة", "30 minutes")}</ToggleGroupItem>
                  <ToggleGroupItem value="60">{t("ساعة", "1 hour")}</ToggleGroupItem>
                </ToggleGroup>
              </Field>
              <NumField id="s-min" label={t("أقل مدة حجز (دقيقة)", "Shortest booking (minutes)")} value={d.minMinutes} onChange={(v) => set("minMinutes")(v ?? 30)} step={30} min={30} />
              <NumField id="s-max" label={t("أطول مدة حجز (دقيقة)", "Longest booking (minutes)")} value={d.maxMinutes} onChange={(v) => set("maxMinutes")(v ?? 30)} step={30} min={30} />
              <NumField id="s-cap-day" label={t("الحد اليومي للشخص (دقيقة)", "Daily limit per person (minutes)")} value={d.dailyCapMinutes} onChange={(v) => set("dailyCapMinutes")(v ?? 30)} step={30} min={30} />
            </>
          )}
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("تراجع", "Cancel")}</Button>
          <Button onClick={save} disabled={pending || !d.name.trim()}>{pending && <Spinner data-icon="inline-start" />}{t("احفظ", "Save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
