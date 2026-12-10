"use client";
// Entry: the member scans the QR on reception's screen with this phone (or taps the NFC card) and confirms with the passkey.
// This page says whether the phone is activated and how to check in.
import { useEffect, useState } from "react";
import { CheckCircle2Icon, QrCodeIcon, SmartphoneIcon } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/components/lang";
import { useMe } from "@/components/use-me";
import { api, errorText } from "@/lib/api";

type Device = { active: boolean; deviceId: string | null; activatedAt: string | null };

export function PassPage() {
  const { me } = useMe();
  const t = useT();
  const [device, setDevice] = useState<Device | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    api<Device>("/me/attendance-device").then(setDevice, (e) => setError(errorText(e)));
  }, [me]);

  if (!me || (!device && !error)) {
    return <div className="mx-auto max-w-md px-4 py-12"><Skeleton className="h-96 rounded-lg" /></div>;
  }

  if (device && !device.active) {
    return (
      <AuthCard title={t("فعّل هاتفك أولًا", "Activate your phone first")}
        description={t("تسجيل الحضور يعمل على هاتف واحد مفعّل. أرسل صورتك من صفحة حسابي، ثم اطلب من الاستقبال رابط التفعيل وافتحه على هذا الهاتف.", "Checking in works on one activated phone. Send your photo from My account, then ask reception for the activation link and open it on this phone.")}>
        <SmartphoneIcon className="mx-auto size-16 text-primary" aria-hidden />
      </AuthCard>
    );
  }

  return (
    <AuthCard title={me.name} description={t("هاتفك مفعّل لتسجيل الحضور.", "Your phone is activated for checking in.")}>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-col items-center gap-4 text-center">
        <CheckCircle2Icon className="size-12 text-success" aria-hidden />
        <QrCodeIcon className="size-10 text-primary" aria-hidden />
        <p>{t("عند وصولك افتح كاميرا هذا الهاتف وامسح الرمز على شاشة الاستقبال، ثم أكّد ببصمتك. امسحه مرة أخرى عند الخروج.", "When you arrive, open this phone's camera and scan the code on reception's screen, then confirm with your fingerprint. Scan it again when you leave.")}</p>
      </div>
    </AuthCard>
  );
}
