"use client";
// The NFC tag at the door opens /t?picc=…&cmac=…; the member confirms with their passkey and is checked in or out.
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
import { cancelled, provePasskey } from "@/lib/passkey";
import type { CheckinResult } from "@/lib/types";

export function Tap() {
  const params = useSearchParams();
  const picc = params.get("picc");
  const cmac = params.get("cmac");
  const { me } = useMe();
  const blocked = usePasskeyBlocker();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const eventId = useRef<string | null>(null);

  async function go() {
    if (!picc || !cmac) return;
    eventId.current ??= crypto.randomUUID();
    setPending(true);
    setError(null);
    try {
      setResult(await provePasskey<CheckinResult>("/checkins/nfc/options", "/checkins/nfc", { picc, cmac, clientEventId: eventId.current }));
    } catch (e) {
      // Each tap is good for one try: after a failure the member taps the tag again.
      setError(cancelled(e) ? "أُغلقت نافذة البصمة. المس البطاقة مرة أخرى." : errorText(e));
    } finally {
      setPending(false);
    }
  }

  if (!picc || !cmac) {
    return (
      <AuthCard title="المس بطاقة الحضور" description="افتح هذه الصفحة بلمس بطاقة NFC عند المدخل.">
        <Button nativeButton={false} render={<Link href="/me/pass" />}>بطاقة الدخول</Button>
      </AuthCard>
    );
  }
  if (result) {
    const inside = result.direction === "in";
    return (
      <AuthCard title={inside ? `أهلًا ${result.user.name}` : `إلى اللقاء ${result.user.name}`}
        description={inside ? (result.autoBookedSeat ? "سُجّل دخولك وحُجز لك مقعد اليوم." : "سُجّل دخولك.") : "سُجّل خروجك."}>
        {inside ? <CircleCheckIcon className="mx-auto size-20 text-success" aria-hidden /> : <LogOutIcon className="mx-auto size-20 text-primary" aria-hidden />}
      </AuthCard>
    );
  }
  return (
    <AuthCard title="تسجيل الحضور" description="أكّد ببصمتك أو قفل هاتفك.">
      <FingerprintIcon className="mx-auto size-16 text-primary" aria-hidden />
      {blocked && <PasskeyBlocked reason={blocked} />}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button size="lg" onClick={go} disabled={pending || !me || error !== null || !!blocked}>
        {pending && <Spinner data-icon="inline-start" />}
        أكّد الحضور
      </Button>
    </AuthCard>
  );
}
