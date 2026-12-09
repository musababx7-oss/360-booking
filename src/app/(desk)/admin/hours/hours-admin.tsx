"use client";
// Weekly opening hours, and dates the space is closed.
import { useState } from "react";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useLoad } from "@/components/use-load";
import { api, errorText } from "@/lib/api";
import { dateLong } from "@/lib/format";
import { AdminTitle } from "../admin-shell";
import { useToday } from "@/components/use-today";
import { fullError } from "../form-bits";

type Day = { weekday: number; closed: boolean; opensAt: string | null; closesAt: string | null };
type Holiday = { day: string; reason: string };
const NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export function HoursAdmin() {
  const hours = useLoad<Day[]>("/admin/opening-hours");
  return (
    <>
      <AdminTitle title="الدوام والعطل" description="بتوقيت ليبيا. الحجز خارج الدوام أو في يوم عطلة غير ممكن." />
      <div className="grid gap-6 xl:grid-cols-2">
        {hours.data ? <WeekForm key={JSON.stringify(hours.data)} initial={hours.data} onSaved={hours.reload} /> : <Skeleton className="h-96 rounded-lg" />}
        <Holidays />
      </div>
    </>
  );
}

function WeekForm({ initial, onSaved }: { initial: Day[]; onSaved: () => void }) {
  const [days, setDays] = useState(() => [...initial].sort((a, b) => a.weekday - b.weekday));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<Day>) => setDays((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  async function save() {
    setPending(true);
    setError(null);
    try {
      await api("/admin/opening-hours", { method: "PUT", body: days.map((d) => (d.closed ? { ...d, opensAt: null, closesAt: null } : d)) });
      toast.success("حُفظ الدوام.");
      onSaved();
    } catch (e) {
      setError(fullError(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>الدوام الأسبوعي</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {days.map((d, i) => (
          <div key={d.weekday} className="flex flex-wrap items-center gap-3">
            <span className="w-20 font-bold">{NAMES[d.weekday]}</span>
            <Switch checked={!d.closed} onCheckedChange={(open) => set(i, open ? { closed: false, opensAt: d.opensAt ?? "09:00", closesAt: d.closesAt ?? "17:00" } : { closed: true })}
              aria-label={`${NAMES[d.weekday]} مفتوح`} />
            {d.closed ? <span className="text-muted-foreground">مغلق</span> : (
              <span className="flex items-center gap-2" dir="ltr">
                <Input type="time" className="w-32" value={d.opensAt ?? ""} onChange={(e) => set(i, { opensAt: e.target.value })} aria-label={`${NAMES[d.weekday]} يفتح`} />
                –
                <Input type="time" className="w-32" value={d.closesAt ?? ""} onChange={(e) => set(i, { closesAt: e.target.value })} aria-label={`${NAMES[d.weekday]} يغلق`} />
              </span>
            )}
          </div>
        ))}
        <Button className="self-start" onClick={save} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}احفظ الدوام</Button>
      </CardContent>
    </Card>
  );
}

function Holidays() {
  const today = useToday();
  const { data, reload } = useLoad<Holiday[]>(today ? `/admin/holidays?from=${today}` : null);
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);

  async function add() {
    setPending(true);
    try {
      await api("/admin/holidays", { body: { day, reason: reason.trim() } });
      toast.success("أُضيف يوم العطلة.");
      setDay("");
      setReason("");
      reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setPending(false);
    }
  }
  async function remove(d: string) {
    try {
      await api(`/admin/holidays/${d}`, { method: "DELETE" });
      reload();
    } catch (e) {
      toast.error(errorText(e));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>أيام العطل القادمة</CardTitle>
        <CardDescription>إغلاق يوم لا يلغي الحجوزات القائمة فيه؛ راجعها مع الاستقبال.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-2">
          <Field className="w-44">
            <FieldLabel htmlFor="h-day">التاريخ</FieldLabel>
            <Input id="h-day" type="date" dir="ltr" min={today ?? undefined} value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <Field className="min-w-40 flex-1">
            <FieldLabel htmlFor="h-reason">السبب</FieldLabel>
            <Input id="h-reason" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="عيد الفطر" />
          </Field>
          <Button onClick={add} disabled={pending || !day || !reason.trim()}>أضف</Button>
        </div>
        <div className="flex flex-col divide-y">
          {!data ? <Skeleton className="h-20" /> : data.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد عطل قادمة.</p> : data.map((h) => (
            <div key={h.day} className="flex items-center gap-3 py-2.5">
              <span className="font-bold">{dateLong(`${h.day}T12:00:00Z`)}</span>
              <span className="text-muted-foreground">{h.reason}</span>
              <Button size="icon" variant="ghost" className="ms-auto" aria-label={`أعد فتح ${h.day}`} onClick={() => remove(h.day)}><Trash2Icon /></Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
