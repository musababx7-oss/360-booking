"use client";
// The NFC tag at the door opens /t?picc=…&cmac=…, and the QR on reception's screen opens /t?q=…; either way the member
// confirms with their passkey and is checked in or out.
import { useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleCheckIcon, FingerprintIcon, LogOutIcon } from "lucide-react";
import { PasskeyBlocked, usePasskeyBlocker } from "@/components/passkey-gate";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useMe } from "@/components/use-me";
import { errorText } from "@/lib/api";
import { useT } from "@/components/lang";
import { cancelled, provePasskey } from "@/lib/passkey";
import type { CheckinResult } from "@/lib/types";

export function Tap() {
  const params = useSearchParams();
  const t = useT();
  const picc = params.get("picc");
  const cmac = params.get("cmac");
  const code = params.get("q"); // the QR on reception's screen
  const { me } = useMe();
  const blocked = usePasskeyBlocker();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const eventId = useRef<string | null>(null);

  async function go() {
    if (!code && !(picc && cmac)) return;
    eventId.current ??= crypto.randomUUID();
    setPending(true);
    setError(null);
    try {
      setResult(code
        ? await provePasskey<CheckinResult>("/checkins/desk/options", "/checkins/desk", { token: code, clientEventId: eventId.current })
        : await provePasskey<CheckinResult>("/checkins/nfc/options", "/checkins/nfc", { picc, cmac, clientEventId: eventId.current }));
    } catch (e) {
      // Each tap or scan is good for one try: after a failure the member taps the tag or scans the code again.
      setError(cancelled(e) ? t("أُغلقت نافذة البصمة. المس البطاقة أو امسح الرمز مرة أخرى.", "The fingerprint prompt was closed. Tap the card or scan the code again.") : errorText(e));
    } finally {
      setPending(false);
    }
  }

  if (!code && !(picc && cmac)) {
    return (
      <AuthCard title={t("امسح رمز الاستقبال", "Scan the reception code")} description={t("افتح هذه الصفحة بمسح الرمز على شاشة الاستقبال بكاميرا هاتفك، أو بلمس بطاقة NFC عند المدخل.", "Open this page by scanning the code on reception's screen with your phone camera, or by tapping the NFC card at the entrance.")}>
        <Button nativeButton={false} render={<Link href="/me/pass" />}>{t("بطاقة الدخول", "Entry pass")}</Button>
      </AuthCard>
    );
  }
  if (result) {
    const inside = result.direction === "in";
    return (
      <AuthCard title={inside ? t(`أهلًا ${result.user.name}`, `Welcome, ${result.user.name}`) : t(`إلى اللقاء ${result.user.name}`, `Goodbye, ${result.user.name}`)}
        description={inside
          ? (result.autoBookedSeat ? t("سُجّل دخولك وحُجز لك مقعد اليوم.", "You're checked in, and a seat is booked for you today.") : t("سُجّل دخولك.", "You're checked in."))
          : t("سُجّل خروجك.", "You're checked out.")}>
        {inside ? <CircleCheckIcon className="mx-auto size-20 text-success" aria-hidden /> : <LogOutIcon className="mx-auto size-20 text-primary" aria-hidden />}
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("تسجيل الحضور", "Check in")} description={t("أكّد ببصمتك أو قفل هاتفك.", "Confirm with your fingerprint or phone lock.")}>
      <FingerprintIcon className="mx-auto size-16 text-primary" aria-hidden />
      {blocked && <PasskeyBlocked reason={blocked} />}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button size="lg" onClick={go} disabled={pending || !me || error !== null || !!blocked}>
        {pending && <Spinner data-icon="inline-start" />}
        {t("أكّد الحضور", "Confirm")}
      </Button>
    </AuthCard>
  );
}
