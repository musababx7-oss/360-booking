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
import { api, errorText } from "@/lib/api";
import type { DeskCheckin } from "@/lib/types";
import { NoPhoto, PersonPhoto } from "./person";
import { ReasonDialog } from "./reason-dialog";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type Outcome = { n: number } & ({ ok: true; r: DeskCheckin } | { ok: false; message: string });
const noSubscribe = () => () => {};

export function Scan() {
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
    }, () => { toast.error("لم نتمكن من فتح الكاميرا."); setCamera(false); });
    return () => { clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [camera]);


  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>امسح بطاقة الدخول</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void check(code); }}>
            <Input ref={input} autoFocus dir="ltr" placeholder="وجّه الماسح إلى الشيفرة…" value={code} onChange={(e) => setCode(e.target.value)} aria-label="شيفرة الدخول" />
            <Button type="submit" size="icon" aria-label="تحقق"><ScanLineIcon /></Button>
          </form>
          {canCamera && (
            <Button variant="outline" onClick={() => setCamera((c) => !c)}>
              {camera ? <CameraOffIcon data-icon="inline-start" /> : <CameraIcon data-icon="inline-start" />}
              {camera ? "أوقف الكاميرا" : "استعمل الكاميرا"}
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
                    <CircleCheckIcon aria-hidden />{outcome.r.direction === "in" ? "دخول" : "خروج"}
                    {outcome.r.autoBookedSeat && " · حُجز له مقعد اليوم"}
                  </p>
                  <p className="text-sm text-muted-foreground">قارن الوجه بالصورة قبل السماح بالدخول.</p>
                  {outcome.r.needsReview && <Alert><AlertDescription>سُجّلت للمراجعة: {outcome.r.needsReview}</AlertDescription></Alert>}
                  <Button size="sm" variant="ghost" onClick={() => setReporting(outcome.r.accessEventId)}>الوجه لا يطابق؟ أبلغ عن مشاركة الحساب</Button>
                </CardContent>
              </Card>
            ) : (
              <Alert variant="destructive" className="border-2">
                <CircleXIcon />
                <AlertTitle>مرفوض</AlertTitle>
                <AlertDescription>{outcome.message}</AlertDescription>
              </Alert>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <ReasonDialog open={reporting !== null} onOpenChange={(o) => !o && setReporting(null)} title="بلاغ مشاركة حساب"
        description="يُسجّل إنذار غير مؤكد، ويقرر المدير بعد المراجعة." label="ما الذي لاحظته؟" confirm="أرسل البلاغ"
        onConfirm={async (note) => {
          await api(`/reception/access-events/${reporting}/report-sharing`, { body: { note } });
          toast.success("سُجّل البلاغ وسيراجعه المدير.");
        }} />
    </div>
  );
}
