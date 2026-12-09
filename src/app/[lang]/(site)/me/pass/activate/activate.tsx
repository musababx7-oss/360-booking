"use client";
// Reception gives a one-time link; opening it on the member's phone makes that phone their attendance device.
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FingerprintIcon } from "lucide-react";
import { toast } from "sonner";
import { PasskeyBlocked, usePasskeyBlocker } from "@/components/passkey-gate";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useMe } from "@/components/use-me";
import { errorText } from "@/lib/api";
import { useT } from "@/components/lang";
import { cancelled, registerPasskey } from "@/lib/passkey";

export function Activate() {
  const token = useSearchParams().get("token");
  const router = useRouter();
  const t = useT();
  const { me } = useMe();
  const blocked = usePasskeyBlocker();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    if (!token) return;
    setPending(true);
    setError(null);
    try {
      await registerPasskey(token);
      toast.success(t("فُعّل هذا الهاتف للحضور.", "This phone is now activated for check-in."));
      router.replace("/me/pass");
    } catch (e) {
      setError(cancelled(e) ? t("أُغلقت نافذة البصمة. اضغط مرة أخرى.", "The fingerprint prompt was closed. Tap again.") : errorText(e));
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <AuthCard title={t("رابط التفعيل ناقص", "The activation link is incomplete")} description={t("اطلب من الاستقبال رابط تفعيل جديدًا وافتحه على هاتفك.", "Ask reception for a new activation link and open it on your phone.")}>
        <Button nativeButton={false} render={<Link href="/me" />}>{t("إلى حسابي", "Go to my account")}</Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("فعّل هاتفك للحضور", "Activate your phone for check-in")}
      description={t(
        `${me ? `${me.name}، ` : ""}سيصبح هذا الهاتف بطاقة دخولك. سيطلب منك بصمتك أو قفل الشاشة. إن كان لديك هاتف مفعّل سابقًا فسيتوقف.`,
        `${me ? `${me.name}, this` : "This"} phone will become your entry pass. It will ask for your fingerprint or screen lock. If another phone was activated before, it will stop working.`,
      )}>
      <FingerprintIcon className="mx-auto size-16 text-primary" aria-hidden />
      {blocked && <PasskeyBlocked reason={blocked} />}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button size="lg" onClick={go} disabled={pending || !me || !!blocked}>
        {pending && <Spinner data-icon="inline-start" />}
        {t("فعّل هذا الهاتف", "Activate this phone")}
      </Button>
    </AuthCard>
  );
}
