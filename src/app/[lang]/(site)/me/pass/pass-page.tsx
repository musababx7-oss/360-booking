"use client";
// My entry pass: unlock with the passkey, then a QR that changes every 30 seconds for reception to scan.
import { useCallback, useEffect, useState } from "react";
import { FingerprintIcon, LockIcon, SmartphoneIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { PasskeyBlocked, usePasskeyBlocker } from "@/components/passkey-gate";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useMe } from "@/components/use-me";
import { ApiError, api, errorText } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import { cancelled, provePasskey } from "@/lib/passkey";
import { PassQr } from "./pass-qr";

type Device = { active: boolean; deviceId: string | null; activatedAt: string | null };
type Qr = { token: string; step: number; expiresAt: string };
type State = "loading" | "no_device" | "locked" | "open";

/** Seconds left until `until`, ticking once a second. */
function useSecondsLeft(until: string | null) {
  const [now, setNow] = useState(0); // read the clock only in the browser, after the first render
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, []);
  return until && now ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000)) : 0;
}

export function PassPage() {
  const { me } = useMe();
  const t = useT();
  const { time } = useFormat();
  const blocked = usePasskeyBlocker();
  const reduce = useReducedMotion();
  const [state, setState] = useState<State>("loading");
  const [qr, setQr] = useState<Qr | null>(null);
  const [unlockedUntil, setUnlockedUntil] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = useSecondsLeft(qr?.expiresAt ?? null);

  const fetchQr = useCallback(async () => {
    try {
      setQr(await api<Qr>("/me/pass/qr"));
      setState("open");
    } catch (e) {
      setQr(null);
      if (e instanceof ApiError && e.code === "no_device") setState("no_device");
      else if (e instanceof ApiError && e.code === "pass_locked") setState("locked");
      else setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    api<Device>("/me/attendance-device").then((d) => (d.active ? fetchQr() : setState("no_device")), (e) => setError(errorText(e)));
  }, [me, fetchQr]);

  // A new code when the current one runs out (and the lock again when the unlock ends).
  useEffect(() => {
    if (!qr) return;
    const t = setTimeout(() => void fetchQr(), Math.max(0, new Date(qr.expiresAt).getTime() - Date.now()) + 300);
    return () => clearTimeout(t);
  }, [qr, fetchQr]);

  async function unlock() {
    setPending(true);
    setError(null);
    try {
      const r = await provePasskey<{ unlockedUntil: string }>("/me/pass/options", "/me/pass/unlock");
      setUnlockedUntil(r.unlockedUntil);
      await fetchQr();
    } catch (e) {
      setError(cancelled(e) ? t("أُغلقت نافذة البصمة. حاول مرة أخرى.", "The fingerprint prompt was closed. Try again.") : errorText(e));
    } finally {
      setPending(false);
    }
  }

  if (!me || state === "loading") {
    return <div className="mx-auto max-w-md px-4 py-12"><Skeleton className="h-96 rounded-lg" /></div>;
  }

  if (state === "no_device") {
    return (
      <AuthCard title={t("فعّل هاتفك أولًا", "Activate your phone first")}
        description={t("بطاقة الدخول تعمل على هاتف واحد مفعّل. أرسل صورتك من صفحة حسابي، ثم اطلب من الاستقبال رابط التفعيل وافتحه على هذا الهاتف.", "The entry pass works on one activated phone. Send your photo from My account, then ask reception for the activation link and open it on this phone.")}>
        <SmartphoneIcon className="mx-auto size-16 text-primary" aria-hidden />
      </AuthCard>
    );
  }

  if (state === "locked") {
    return (
      <AuthCard title={t("بطاقة الدخول", "Entry pass")} description={t("افتح البطاقة ببصمتك أو قفل هاتفك لتظهر الشيفرة.", "Unlock the pass with your fingerprint or phone lock to show the code.")}>
        <LockIcon className="mx-auto size-16 text-primary" aria-hidden />
        {blocked && <PasskeyBlocked reason={blocked} />}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button size="lg" onClick={unlock} disabled={pending || !!blocked}>
          {pending ? <Spinner data-icon="inline-start" /> : <FingerprintIcon data-icon="inline-start" />}
          {t("افتح البطاقة", "Unlock pass")}
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={me.name} description={t("اعرض هذه الشيفرة على الاستقبال. تتغير كل 30 ثانية.", "Show this code at reception. It changes every 30 seconds.")}>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-col items-center gap-4">
        <AnimatePresence mode="wait" initial={false}>
          {qr && (
            <motion.div key={qr.step} className="rounded-lg bg-white p-3 ring-6 ring-brand"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <PassQr value={qr.token} />
            </motion.div>
          )}
        </AnimatePresence>
        <div className="d-radial-progress text-primary" role="progressbar" aria-label={t("ثوانٍ حتى الشيفرة التالية", "Seconds until the next code")}
          aria-valuenow={left} aria-valuemin={0} aria-valuemax={30}
          style={{ "--value": (left / 30) * 100, "--size": "3.5rem", "--thickness": "4px" } as React.CSSProperties}>
          <span className="text-sm font-bold text-foreground" dir="ltr">{left}</span>
        </div>
        {unlockedUntil && <p className="text-sm text-muted-foreground">{t(`تبقى البطاقة مفتوحة حتى ${time(unlockedUntil)}.`, `The pass stays unlocked until ${time(unlockedUntil)}.`)}</p>}
      </div>
    </AuthCard>
  );
}
