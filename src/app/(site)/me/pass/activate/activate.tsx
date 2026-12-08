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
import { cancelled, registerPasskey } from "@/lib/passkey";

export function Activate() {
  const token = useSearchParams().get("token");
  const router = useRouter();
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
      toast.success("فُعّل هذا الهاتف للحضور.");
      router.replace("/me/pass");
    } catch (e) {
      setError(cancelled(e) ? "أُغلقت نافذة البصمة. اضغط مرة أخرى." : errorText(e));
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <AuthCard title="رابط التفعيل ناقص" description="اطلب من الاستقبال رابط تفعيل جديدًا وافتحه على هاتفك.">
        <Button nativeButton={false} render={<Link href="/me" />}>إلى حسابي</Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="فعّل هاتفك للحضور" description={`${me ? `${me.name}، ` : ""}سيصبح هذا الهاتف بطاقة دخولك. سيطلب منك بصمتك أو قفل الشاشة. إن كان لديك هاتف مفعّل سابقًا فسيتوقف.`}>
      <FingerprintIcon className="mx-auto size-16 text-primary" aria-hidden />
      {blocked && <PasskeyBlocked reason={blocked} />}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button size="lg" onClick={go} disabled={pending || !me || !!blocked}>
        {pending && <Spinner data-icon="inline-start" />}
        فعّل هذا الهاتف
      </Button>
    </AuthCard>
  );
}
