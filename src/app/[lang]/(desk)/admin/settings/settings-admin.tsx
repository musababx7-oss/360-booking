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
import { useT } from "@/components/lang";
import { useLoad } from "@/components/use-load";
import { api } from "@/lib/api";
import { AdminTitle } from "../admin-shell";
import { CheckField, NumField, fullError } from "../form-bits";

type Settings = {
  releaseAfterMin: number; restoreWindowMin: number; payHoldMin: number; extraPagePrice: number; extraRoomHourPrice: number;
  suspensionDays: number; releaseSeats: boolean; passUnlockMin: number; checkinEarlyMin: number; offlineMaxAgeMin: number | null;
  strikeExpiryDays: number | null; subPayHoldMin: number;
  assistantMembers: boolean; assistantReception: boolean; assistantManager: boolean; assistantDailyMember: number; assistantDailyStaff: number;
};
type Tier = { minHoursBefore: number; refundPercent: number };
type Tiers = { bookingKind: "seat" | "room"; tiers: Tier[] }[];

export function SettingsAdmin() {
  const settings = useLoad<Settings>("/admin/settings");
  const tiers = useLoad<Tiers>("/admin/refund-tiers");
  const t = useT();
  return (
    <>
      <AdminTitle title={t("الإعدادات والاسترداد", "Settings and refunds")} description={t("قواعد التشغيل اليومية. التغيير يسري على العمليات الجديدة فورًا.", "Day-to-day operating rules. Changes apply to new actions right away.")} />
      <div className="flex flex-col gap-6">
        {settings.data ? <SettingsForm key={JSON.stringify(settings.data)} initial={settings.data} onSaved={settings.reload} />
          : settings.error?.code === "not_found" ? <Alert><AlertDescription>{t("لم تُضبط الإعدادات بعد.", "Settings have not been set up yet.")}</AlertDescription></Alert> : <Skeleton className="h-96 rounded-lg" />}
        <div className="grid gap-6 lg:grid-cols-2">
          {tiers.data ? tiers.data.map((tier) => <TierForm key={tier.bookingKind + JSON.stringify(tier.tiers)} kind={tier.bookingKind} initial={tier.tiers} onSaved={tiers.reload} />)
            : <Skeleton className="h-64 rounded-lg lg:col-span-2" />}
        </div>
      </div>
    </>
  );
}

function SettingsForm({ initial, onSaved }: { initial: Settings; onSaved: () => void }) {
  const [s, setS] = useState(initial);
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  const num = (k: keyof Settings) => (v: number | null) => setS((x) => ({ ...x, [k]: v ?? 0 }));

  async function save() {
    setPending(true);
    setError(null);
    try {
      await api("/admin/settings", { method: "PATCH", body: s });
      toast.success(t("حُفظت الإعدادات.", "Settings saved."));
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
      <CardHeader><CardTitle>{t("الإعدادات", "Settings")}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-6">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {Section({ title: t("الدفع", "Payment"), children: <>
          <NumField id="payHold" label={t("مهلة دفع الحجز (دقيقة)", "Time to pay for a booking (minutes)")} value={s.payHoldMin} onChange={num("payHoldMin")} min={1} hint={t("يُلغى الحجز غير المدفوع بعدها", "An unpaid booking is cancelled after this")} />
          <NumField id="subHold" label={t("مهلة دفع الاشتراك (دقيقة)", "Time to pay for a subscription (minutes)")} value={s.subPayHoldMin} onChange={num("subPayHoldMin")} min={1} />
          <NumField id="page" label={t("سعر الصفحة الإضافية (د.ل)", "Extra page price (LYD)")} value={s.extraPagePrice} onChange={num("extraPagePrice")} step={0.05} />
          <NumField id="roomHour" label={t("سعر ساعة القاعة الإضافية (د.ل)", "Extra meeting room hour price (LYD)")} value={s.extraRoomHourPrice} onChange={num("extraRoomHourPrice")} step={0.5} />
        </> })}
        {Section({ title: t("الحضور", "Attendance"), children: <>
          <NumField id="release" label={t("الإفراج عن الحجز بعد عدم الحضور (دقيقة)", "Release a booking after a no-show (minutes)")} value={s.releaseAfterMin} onChange={num("releaseAfterMin")} min={1} />
          <NumField id="restore" label={t("مهلة استرجاع حجز أُفرج عنه (دقيقة)", "Time to restore a released booking (minutes)")} value={s.restoreWindowMin} onChange={num("restoreWindowMin")} />
          <NumField id="early" label={t("الدخول المبكر لحجز القاعة (دقيقة)", "Early check-in for a meeting room booking (minutes)")} value={s.checkinEarlyMin} onChange={num("checkinEarlyMin")} />
          <NumField id="unlock" label={t("مدة فتح بطاقة الدخول (دقيقة)", "How long an entry pass stays unlocked (minutes)")} value={s.passUnlockMin} onChange={num("passUnlockMin")} min={1} />
          <NumField id="offline" label={t("أقدم تسجيل دون اتصال (دقيقة)", "Oldest offline check-in accepted (minutes)")} value={s.offlineMaxAgeMin} onChange={set("offlineMaxAgeMin")} nullable hint={t("فارغ = اليوم نفسه فقط", "Empty = same day only")} />
          <div className="flex items-end"><CheckField id="releaseSeats" label={t("الإفراج يشمل المقاعد اليومية", "Release also applies to daily seats")} checked={s.releaseSeats} onChange={set("releaseSeats")} /></div>
        </> })}
        {Section({ title: t("الإنذارات", "Strikes"), children: <>
          <NumField id="susp" label={t("مدة الإيقاف (أيام)", "Suspension length (days)")} value={s.suspensionDays} onChange={num("suspensionDays")} min={1} />
          <NumField id="strikeExp" label={t("سقوط الإنذار بعد (أيام)", "A strike expires after (days)")} value={s.strikeExpiryDays} onChange={set("strikeExpiryDays")} nullable hint={t("فارغ = لا يسقط", "Empty = never expires")} />
        </> })}
        {Section({ title: t("مساعد Claude", "Claude assistant"), children: <>
          <div className="flex items-end"><CheckField id="asMembers" label={t("متاح للأعضاء", "Available to members")} checked={s.assistantMembers} onChange={set("assistantMembers")} /></div>
          <div className="flex items-end"><CheckField id="asReception" label={t("متاح للاستقبال", "Available to reception")} checked={s.assistantReception} onChange={set("assistantReception")} /></div>
          <div className="flex items-end"><CheckField id="asManager" label={t("متاح للمدير", "Available to the manager")} checked={s.assistantManager} onChange={set("assistantManager")} /></div>
          <NumField id="asDailyMember" label={t("رسائل العضو في اليوم", "Messages per member per day")} value={s.assistantDailyMember} onChange={num("assistantDailyMember")} min={0} hint={t("0 = لا رسائل", "0 = no messages")} />
          <NumField id="asDailyStaff" label={t("رسائل الموظف في اليوم", "Messages per staff member per day")} value={s.assistantDailyStaff} onChange={num("assistantDailyStaff")} min={0} hint={t("للاستقبال والمدير، 0 = لا رسائل", "For reception and the manager, 0 = no messages")} />
        </> })}
        <Button className="self-start" onClick={save} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}{t("احفظ الإعدادات", "Save settings")}</Button>
      </CardContent>
    </Card>
  );
}

function TierForm({ kind, initial, onSaved }: { kind: "seat" | "room"; initial: Tier[]; onSaved: () => void }) {
  const [tiers, setTiers] = useState(initial.length ? initial : [{ minHoursBefore: 0, refundPercent: 0 }]);
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<Tier>) => setTiers((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function save() {
    setPending(true);
    setError(null);
    try {
      await api("/admin/refund-tiers", { method: "PUT", body: { bookingKind: kind, tiers: [...tiers].sort((a, b) => b.minHoursBefore - a.minHoursBefore) } });
      toast.success(t("حُفظت نسب الاسترداد.", "Refund rates saved."));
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
        <CardTitle>{kind === "seat" ? t("استرداد إلغاء المقعد", "Seat cancellation refunds") : t("استرداد إلغاء القاعة", "Meeting room cancellation refunds")}</CardTitle>
        <CardDescription>{t("يُضاف المبلغ المسترد إلى رصيد العضو. يلزم سطر لـ 0 ساعة (الإلغاء المتأخر).", "The refund goes to the member's credit. A row for 0 hours (late cancellation) is required.")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {tiers.map((tier, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span>{t("قبل", "Cancelled")}</span>
            <Input type="number" dir="ltr" min={0} className="w-24" value={tier.minHoursBefore} onChange={(e) => set(i, { minHoursBefore: Number(e.target.value) })} aria-label={t("ساعات قبل الموعد", "Hours before the start")} />
            <span>{t("ساعة أو أكثر يُسترد", "or more hours before the start: refund")}</span>
            <Input type="number" dir="ltr" min={0} max={100} className="w-20" value={tier.refundPercent} onChange={(e) => set(i, { refundPercent: Number(e.target.value) })} aria-label={t("نسبة الاسترداد", "Refund percent")} />
            <span>%</span>
            {tiers.length > 1 && <Button size="icon" variant="ghost" aria-label={t("احذف السطر", "Delete row")} onClick={() => setTiers((x) => x.filter((_, j) => j !== i))}><Trash2Icon /></Button>}
          </div>
        ))}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setTiers((x) => [...x, { minHoursBefore: 24, refundPercent: 100 }])} disabled={tiers.length >= 10}><PlusIcon data-icon="inline-start" />{t("سطر", "Row")}</Button>
          <Button size="sm" onClick={save} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}{t("احفظ", "Save")}</Button>
        </div>
      </CardContent>
    </Card>
  );
}
