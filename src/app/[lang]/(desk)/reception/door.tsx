"use client";
// The reception screen at the door: a QR that changes every 30 seconds, which members scan with their own phone,
// and the people who just checked in, so reception can compare each face with the photo.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { QrCode } from "@/components/qr-code";
import { useFormat, useT } from "@/components/lang";
import { api, errorText } from "@/lib/api";
import type { NowInside } from "@/lib/types";
import { NoPhoto, PersonPhoto } from "./person";
import { ReasonDialog } from "./reason-dialog";

type DoorQr = { token: string; url: string; step: number; expiresAt: string };
const RECENT = 6;

/** The current code, fetched again as soon as it runs out. */
function useDoorQr() {
  const [qr, setQr] = useState<DoorQr | null>(null);
  const [failed, setFailed] = useState(false);
  const fetchQr = useCallback(() => {
    api<DoorQr>("/reception/door-qr").then((q) => { setQr(q); setFailed(false); }, (e) => { setFailed(true); toast.error(errorText(e)); });
  }, []);
  useEffect(() => { fetchQr(); }, [fetchQr]);
  useEffect(() => {
    if (!qr) return;
    const timer = setTimeout(fetchQr, Math.max(500, new Date(qr.expiresAt).getTime() - Date.now() + 300));
    return () => clearTimeout(timer);
  }, [qr, fetchQr]);
  return { qr, failed, retry: fetchQr };
}

/** Seconds left until `until`, ticking once a second. */
function useSecondsLeft(until: string | null) {
  const [now, setNow] = useState(0); // the clock is read only in the browser, after the first render
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);
  return until && now ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000)) : 0;
}

export function Door() {
  const t = useT();
  const { time } = useFormat();
  const { qr, failed, retry } = useDoorQr();
  const left = useSecondsLeft(qr?.expiresAt ?? null);
  const [inside, setInside] = useState<NowInside | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  useEffect(() => {
    const load = () => api<NowInside>("/reception/now").then(setInside, () => {});
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, []);

  const recent = inside ? [...inside.people].sort((a, b) => b.checkinAt.localeCompare(a.checkinAt)).slice(0, RECENT) : null;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("امسح الرمز بهاتفك", "Scan the code with your phone")}</CardTitle>
          <CardDescription>{t("يفتح العضو كاميرا هاتفه المفعّل ويمسح الرمز، ثم يؤكد ببصمته. المسح نفسه يسجّل الدخول أو الخروج.", "The member points the camera of their activated phone at the code, then confirms with their fingerprint. The same scan checks them in or out.")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          {qr ? (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={qr.step} className="w-full max-w-sm rounded-lg bg-white p-3 ring-6 ring-brand"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                <QrCode value={qr.url} size={384} />
              </motion.div>
            </AnimatePresence>
          ) : failed ? <Button variant="outline" onClick={retry}>{t("أعد المحاولة", "Try again")}</Button> : <Skeleton className="aspect-square w-full max-w-sm rounded-lg" />}
          <div className="d-radial-progress text-primary" role="progressbar" aria-label={t("ثوانٍ حتى الرمز التالي", "Seconds until the next code")}
            aria-valuenow={left} aria-valuemin={0} aria-valuemax={30}
            style={{ "--value": (left / 30) * 100, "--size": "3.5rem", "--thickness": "4px" } as React.CSSProperties}>
            <span className="text-sm font-bold text-foreground" dir="ltr">{left}</span>
          </div>
          <p className="text-center text-sm text-muted-foreground">{t("الرمز يتغير كل 30 ثانية، فلا يفيد تصويره.", "The code changes every 30 seconds, so a photo of it is no use.")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("آخر من سجّل دخوله", "Who just checked in")}</CardTitle>
          <CardDescription>{t("قارن كل وجه بالصورة قبل السماح بالدخول.", "Compare each face with the photo before letting them in.")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          {recent === null ? <Skeleton className="h-40" /> : recent.length === 0 ? <p className="py-6 text-muted-foreground">{t("لم يسجّل أحد دخوله بعد.", "Nobody has checked in yet.")}</p> : recent.map((p, i) => (
            <motion.div key={p.visitId} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 py-3">
              <PersonPhoto name={p.name} photoKey={p.photoKey} size={i === 0 ? "lg" : "md"} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className={i === 0 ? "text-2xl font-bold" : "font-bold"}>{p.name}</span>
                <span className="text-sm text-muted-foreground">{t(`دخل ${time(p.checkinAt)}`, `In at ${time(p.checkinAt)}`)}</span>
                <NoPhoto photoKey={p.photoKey} />
              </div>
              {i === 0 && <Badge>{t("الأحدث", "Latest")}</Badge>}
              {p.accessEventId && <Button size="sm" variant="ghost" onClick={() => setReporting(p.accessEventId)}>{t("الوجه لا يطابق؟ أبلغ", "Face doesn't match? Report")}</Button>}
            </motion.div>
          ))}
        </CardContent>
      </Card>
      <ReasonDialog open={reporting !== null} onOpenChange={(o) => !o && setReporting(null)} title={t("بلاغ مشاركة حساب", "Report account sharing")}
        description={t("يُسجّل إنذار غير مؤكد، ويقرر المدير بعد المراجعة.", "An unconfirmed strike is recorded; the manager decides after review.")} label={t("ما الذي لاحظته؟", "What did you notice?")} confirm={t("أرسل البلاغ", "Send report")}
        onConfirm={async (note) => {
          await api(`/reception/access-events/${reporting}/report-sharing`, { body: { note } });
          toast.success(t("سُجّل البلاغ وسيراجعه المدير.", "Report recorded. The manager will review it."));
        }} />
    </div>
  );
}
