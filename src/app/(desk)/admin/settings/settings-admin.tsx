"use client";
// The rules the platform applies every day, and how much a cancellation gets back.
import { useState } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useLoad } from "@/components/use-load";
import { api } from "@/lib/api";
import { AdminTitle } from "../admin-shell";
import { CheckField, NumField, fullError } from "../form-bits";

type Settings = {
  releaseAfterMin: number; restoreWindowMin: number; payHoldMin: number; extraPagePrice: number; extraRoomHourPrice: number;
  suspensionDays: number; releaseSeats: boolean; passUnlockMin: number; checkinEarlyMin: number; offlineMaxAgeMin: number | null;
  strikeExpiryDays: number | null; subPayHoldMin: number;
};
type Tier = { minHoursBefore: number; refundPercent: number };
type Tiers = { bookingKind: "seat" | "room"; tiers: Tier[] }[];

export function SettingsAdmin() {
  const settings = useLoad<Settings>("/admin/settings");
  const tiers = useLoad<Tiers>("/admin/refund-tiers");
  return (
    <>
      <AdminTitle title="الإعدادات والاسترداد" description="قواعد التشغيل اليومية. التغيير يسري على العمليات الجديدة فورًا." />
      <div className="flex flex-col gap-6">
        {settings.data ? <SettingsForm key={JSON.stringify(settings.data)} initial={settings.data} onSaved={settings.reload} />
          : settings.error?.code === "not_found" ? <Alert><AlertDescription>لم تُضبط الإعدادات بعد.</AlertDescription></Alert> : <Skeleton className="h-96 rounded-lg" />}
        <div className="grid gap-6 lg:grid-cols-2">
          {tiers.data ? tiers.data.map((t) => <TierForm key={t.bookingKind + JSON.stringify(t.tiers)} kind={t.bookingKind} initial={t.tiers} onSaved={tiers.reload} />)
            : <Skeleton className="h-64 rounded-lg lg:col-span-2" />}
        </div>
      </div>
    </>
  );
}

function SettingsForm({ initial, onSaved }: { initial: Settings; onSaved: () => void }) {
  const [s, setS] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  const num = (k: keyof Settings) => (v: number | null) => setS((x) => ({ ...x, [k]: v ?? 0 }));

  async function save() {
    setPending(true);
    setError(null);
    try {
      await api("/admin/settings", { method: "PATCH", body: s });
      toast.success("حُفظت الإعدادات.");
      onSaved();
    } catch (e) {
      setError(fullError(e));
    } finally {
      setPending(false);
    }
  }

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="flex flex-col gap-3">
      <h3 className="font-bold">{title}</h3>
      <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</FieldGroup>
    </section>
  );

  return (
    <Card>
      <CardHeader><CardTitle>الإعدادات</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-6">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {Section({ title: "الدفع", children: <>
          <NumField id="payHold" label="مهلة دفع الحجز (دقيقة)" value={s.payHoldMin} onChange={num("payHoldMin")} min={1} hint="يُلغى الحجز غير المدفوع بعدها" />
          <NumField id="subHold" label="مهلة دفع الاشتراك (دقيقة)" value={s.subPayHoldMin} onChange={num("subPayHoldMin")} min={1} />
          <NumField id="page" label="سعر الصفحة الإضافية (د.ل)" value={s.extraPagePrice} onChange={num("extraPagePrice")} step={0.05} />
          <NumField id="roomHour" label="سعر ساعة القاعة الإضافية (د.ل)" value={s.extraRoomHourPrice} onChange={num("extraRoomHourPrice")} step={0.5} />
        </> })}
        {Section({ title: "الحضور", children: <>
          <NumField id="release" label="الإفراج عن الحجز بعد عدم الحضور (دقيقة)" value={s.releaseAfterMin} onChange={num("releaseAfterMin")} min={1} />
          <NumField id="restore" label="مهلة استرجاع حجز أُفرج عنه (دقيقة)" value={s.restoreWindowMin} onChange={num("restoreWindowMin")} />
          <NumField id="early" label="الدخول المبكر لحجز القاعة (دقيقة)" value={s.checkinEarlyMin} onChange={num("checkinEarlyMin")} />
          <NumField id="unlock" label="مدة فتح بطاقة الدخول (دقيقة)" value={s.passUnlockMin} onChange={num("passUnlockMin")} min={1} />
          <NumField id="offline" label="أقدم تسجيل دون اتصال (دقيقة)" value={s.offlineMaxAgeMin} onChange={set("offlineMaxAgeMin")} nullable hint="فارغ = اليوم نفسه فقط" />
          <div className="flex items-end"><CheckField id="releaseSeats" label="الإفراج يشمل المقاعد اليومية" checked={s.releaseSeats} onChange={set("releaseSeats")} /></div>
        </> })}
        {Section({ title: "الإنذارات", children: <>
          <NumField id="susp" label="مدة الإيقاف (أيام)" value={s.suspensionDays} onChange={num("suspensionDays")} min={1} />
          <NumField id="strikeExp" label="سقوط الإنذار بعد (أيام)" value={s.strikeExpiryDays} onChange={set("strikeExpiryDays")} nullable hint="فارغ = لا يسقط" />
        </> })}
        <Button className="self-start" onClick={save} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}احفظ الإعدادات</Button>
      </CardContent>
    </Card>
  );
}

function TierForm({ kind, initial, onSaved }: { kind: "seat" | "room"; initial: Tier[]; onSaved: () => void }) {
  const [tiers, setTiers] = useState(initial.length ? initial : [{ minHoursBefore: 0, refundPercent: 0 }]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<Tier>) => setTiers((t) => t.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save() {
    setPending(true);
    setError(null);
    try {
      await api("/admin/refund-tiers", { method: "PUT", body: { bookingKind: kind, tiers: [...tiers].sort((a, b) => b.minHoursBefore - a.minHoursBefore) } });
      toast.success("حُفظت نسب الاسترداد.");
      onSaved();
    } catch (e) {
      setError(fullError(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>استرداد إلغاء {kind === "seat" ? "المقعد" : "القاعة"}</CardTitle>
        <CardDescription>يُضاف المبلغ المسترد إلى رصيد العضو. يلزم سطر لـ 0 ساعة (الإلغاء المتأخر).</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {tiers.map((t, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span>قبل</span>
            <Input type="number" dir="ltr" min={0} className="w-24" value={t.minHoursBefore} onChange={(e) => set(i, { minHoursBefore: Number(e.target.value) })} aria-label="ساعات قبل الموعد" />
            <span>ساعة أو أكثر يُسترد</span>
            <Input type="number" dir="ltr" min={0} max={100} className="w-20" value={t.refundPercent} onChange={(e) => set(i, { refundPercent: Number(e.target.value) })} aria-label="نسبة الاسترداد" />
            <span>%</span>
            {tiers.length > 1 && <Button size="icon" variant="ghost" aria-label="احذف السطر" onClick={() => setTiers((x) => x.filter((_, j) => j !== i))}><Trash2Icon /></Button>}
          </div>
        ))}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setTiers((x) => [...x, { minHoursBefore: 24, refundPercent: 100 }])} disabled={tiers.length >= 10}><PlusIcon data-icon="inline-start" />سطر</Button>
          <Button size="sm" onClick={save} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}احفظ</Button>
        </div>
      </CardContent>
    </Card>
  );
}
