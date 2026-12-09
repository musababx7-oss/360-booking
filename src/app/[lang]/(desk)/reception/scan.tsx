"use client";
// Checking people in by their pass: a USB scanner types the code and presses Enter, or the camera reads it where the browser can.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CameraIcon, CameraOffIcon, CircleCheckIcon, CircleXIcon, ScanLineIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/components/lang";
import { api, errorText } from "@/lib/api";
import type { DeskCheckin } from "@/lib/types";
import { NoPhoto, PersonPhoto } from "./person";
import { ReasonDialog } from "./reason-dialog";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type Outcome = { n: number } & ({ ok: true; r: DeskCheckin } | { ok: false; message: string });
const noSubscribe = () => () => {};

export function Scan() {
  const t = useT();
  const [code, setCode] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [camera, setCamera] = useState(false);
  const canCamera = useSyncExternalStore(noSubscribe, () => "BarcodeDetector" in window, () => false);
  const [reporting, setReporting] = useState<string | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  async function check(token: string) {
    if (busy.current || !token.trim()) return;
    busy.current = true;
    try {
      const r = await api<DeskCheckin>("/checkins/qr", { body: { token: token.trim(), clientEventId: crypto.randomUUID() } });
      setOutcome((o) => ({ n: (o?.n ?? 0) + 1, ok: true, r }));
    } catch (e) {
      setOutcome((o) => ({ n: (o?.n ?? 0) + 1, ok: false, message: errorText(e) }));
    } finally {
      busy.current = false;
      setCode("");
      input.current?.focus();
    }
  }

  // The camera reads a code every 400 ms while it is on.
  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval>;
    const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const detector = new Ctor({ formats: ["qr_code"] });
    let last = "";
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then((s) => {
      stream = s;
      if (!video.current) return;
      video.current.srcObject = s;
      void video.current.play();
      timer = setInterval(async () => {
        if (!video.current || busy.current) return;
        const [hit] = await detector.detect(video.current).catch(() => []);
        if (hit && hit.rawValue !== last) { last = hit.rawValue; void check(hit.rawValue); }
      }, 400);
    }, () => { toast.error(t("لم نتمكن من فتح الكاميرا.", "Could not open the camera.")); setCamera(false); });
    return () => { clearInterval(timer); stream?.getTracks().forEach((track) => track.stop()); };
  }, [camera, t]);


  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>{t("امسح بطاقة الدخول", "Scan the entry pass")}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void check(code); }}>
            <Input ref={input} autoFocus dir="ltr" placeholder={t("وجّه الماسح إلى الشيفرة…", "Point the scanner at the code…")} value={code} onChange={(e) => setCode(e.target.value)} aria-label={t("شيفرة الدخول", "Entry code")} />
            <Button type="submit" size="icon" aria-label={t("تحقق", "Check")}><ScanLineIcon /></Button>
          </form>
          {canCamera && (
            <Button variant="outline" onClick={() => setCamera((c) => !c)}>
              {camera ? <CameraOffIcon data-icon="inline-start" /> : <CameraIcon data-icon="inline-start" />}
              {camera ? t("أوقف الكاميرا", "Stop the camera") : t("استعمل الكاميرا", "Use the camera")}
            </Button>
          )}
          {camera && <video ref={video} muted playsInline className="aspect-square w-full rounded-lg bg-ink object-cover" />}
        </CardContent>
      </Card>

      <AnimatePresence mode="wait">
        {outcome && (
          <motion.div key={outcome.n}
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {outcome.ok ? (
              <Card className="border-2 border-success">
                <CardContent className="flex flex-col items-center gap-3 text-center">
                  <PersonPhoto name={outcome.r.user.name} photoKey={outcome.r.user.photoKey} size="lg" />
                  <p className="text-2xl font-bold">{outcome.r.user.name}</p>
                  <NoPhoto photoKey={outcome.r.user.photoKey} />
                  <p className="flex items-center gap-2 text-lg font-bold text-success">
                    <CircleCheckIcon aria-hidden />{outcome.r.direction === "in" ? t("دخول", "Checked in") : t("خروج", "Checked out")}
                    {outcome.r.autoBookedSeat && t(" · حُجز له مقعد اليوم", " · Seat booked for today")}
                  </p>
                  <p className="text-sm text-muted-foreground">{t("قارن الوجه بالصورة قبل السماح بالدخول.", "Compare the face with the photo before letting them in.")}</p>
                  {outcome.r.needsReview && <Alert><AlertDescription>{t("سُجّلت للمراجعة: ", "Flagged for review: ")}{outcome.r.needsReview}</AlertDescription></Alert>}
                  <Button size="sm" variant="ghost" onClick={() => setReporting(outcome.r.accessEventId)}>{t("الوجه لا يطابق؟ أبلغ عن مشاركة الحساب", "Face doesn't match? Report account sharing")}</Button>
                </CardContent>
              </Card>
            ) : (
              <Alert variant="destructive" className="border-2">
                <CircleXIcon />
                <AlertTitle>{t("مرفوض", "Denied")}</AlertTitle>
                <AlertDescription>{outcome.message}</AlertDescription>
              </Alert>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <ReasonDialog open={reporting !== null} onOpenChange={(o) => !o && setReporting(null)} title={t("بلاغ مشاركة حساب", "Report account sharing")}
        description={t("يُسجّل إنذار غير مؤكد، ويقرر المدير بعد المراجعة.", "An unconfirmed strike is recorded; the manager decides after review.")} label={t("ما الذي لاحظته؟", "What did you notice?")} confirm={t("أرسل البلاغ", "Send report")}
        onConfirm={async (note) => {
          await api(`/reception/access-events/${reporting}/report-sharing`, { body: { note } });
          toast.success(t("سُجّل البلاغ وسيراجعه المدير.", "Report recorded. The manager will review it."));
        }} />
    </div>
  );
}
