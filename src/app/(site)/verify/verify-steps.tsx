"use client";
// Confirms the email, then the phone, each with a 6-digit code. Both are needed before the first booking.
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2Icon } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "../login/login-form";

type SessionUser = { email: string; emailVerified: boolean; phoneNumber?: string | null; phoneNumberVerified?: boolean; otpChannel?: string };

/** 091 234 5678, 0912345678, 218912345678 or +218912345678 → +218912345678; anything else → null. */
export function libyanPhone(raw: string) {
  const d = raw.replace(/\D/g, "");
  const local = d.startsWith("218") ? d.slice(3) : d.startsWith("0") ? d.slice(1) : d;
  return /^9[1-5]\d{7}$/.test(local) ? `+218${local}` : null;
}

function Code({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <InputOTP maxLength={6} value={value} onChange={onChange} inputMode="numeric" autoComplete="one-time-code" containerClassName="justify-center" dir="ltr">
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="size-12 text-lg" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

export function VerifySteps() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const { data: session, isPending, refetch } = authClient.useSession();
  const user = session?.user as SessionUser | undefined;

  useEffect(() => {
    if (!isPending && !session) router.replace(`/login?next=${encodeURIComponent(`/verify?next=${next}`)}`);
  }, [isPending, session, router, next]);

  if (isPending || !user) return <AuthCard title="تأكيد الحساب"><Skeleton className="h-40" /></AuthCard>;

  if (user.emailVerified && user.phoneNumberVerified) {
    return (
      <AuthCard title="حسابك جاهز">
        <div className="flex flex-col items-center gap-4 text-center">
          <CheckCircle2Icon className="size-12 text-success" aria-hidden />
          <p>تأكد بريدك ورقم هاتفك. يمكنك الحجز الآن.</p>
          <Button size="lg" onClick={() => router.push(next)}>متابعة</Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="تأكيد الحساب" description={`الخطوة ${user.emailVerified ? 2 : 1} من 2`}>
      {user.emailVerified ? <PhoneStep user={user} onDone={refetch} /> : <EmailStep email={user.email} onDone={refetch} />}
    </AuthCard>
  );
}

function EmailStep({ email, onDone }: { email: string; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setPending(true);
    setError(null);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" });
    setPending(false);
    if (error) return setError("تعذّر إرسال الرمز. حاول بعد قليل.");
    setSent(true);
  }

  async function verify() {
    setPending(true);
    setError(null);
    const { error } = await authClient.emailOtp.verifyEmail({ email, otp: code });
    setPending(false);
    if (error) return setError("الرمز غير صحيح أو انتهت صلاحيته.");
    onDone();
  }

  return (
    <FieldGroup>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <p>نرسل رمزًا من 6 أرقام إلى <b dir="ltr">{email}</b>.</p>
      {sent ? (
        <>
          <Field>
            <FieldLabel>الرمز</FieldLabel>
            <Code value={code} onChange={setCode} />
            <FieldDescription>صالح لمدة 10 دقائق.</FieldDescription>
          </Field>
          <Button size="lg" onClick={verify} disabled={pending || code.length !== 6}>
            {pending && <Spinner data-icon="inline-start" />}
            تأكيد البريد
          </Button>
          <Button variant="link" onClick={send} disabled={pending}>أعد إرسال الرمز</Button>
        </>
      ) : (
        <Button size="lg" onClick={send} disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          أرسل الرمز
        </Button>
      )}
    </FieldGroup>
  );
}

function PhoneStep({ user, onDone }: { user: SessionUser; onDone: () => void }) {
  const [raw, setRaw] = useState(user.phoneNumber ?? "");
  const [channel, setChannel] = useState(user.otpChannel === "sms" ? "sms" : "whatsapp");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const phone = libyanPhone(raw);
    if (!phone) return setError("اكتب رقم هاتف ليبيًا صحيحًا، مثل 091 234 5678.");
    setPending(true);
    setError(null);
    // The code goes by the channel saved on the account, so save the choice first.
    await authClient.updateUser({ otpChannel: channel } as Record<string, string>);
    const { error } = await authClient.phoneNumber.sendOtp({ phoneNumber: phone });
    setPending(false);
    if (error) return setError("تعذّر إرسال الرمز. تأكد من الرقم وحاول بعد قليل.");
    setSentTo(phone);
  }

  async function verify() {
    setPending(true);
    setError(null);
    const { error } = await authClient.phoneNumber.verify({ phoneNumber: sentTo!, code, updatePhoneNumber: true });
    setPending(false);
    if (error) return setError(error.code === "PHONE_NUMBER_EXIST" ? "هذا الرقم مسجّل في حساب آخر." : "الرمز غير صحيح أو انتهت صلاحيته.");
    onDone();
  }

  return (
    <FieldGroup>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {sentTo ? (
        <>
          <p>أرسلنا رمزًا إلى <b dir="ltr">{sentTo}</b> عبر {channel === "sms" ? "رسالة نصية" : "واتساب"}.</p>
          <Field>
            <FieldLabel>الرمز</FieldLabel>
            <Code value={code} onChange={setCode} />
          </Field>
          <Button size="lg" onClick={verify} disabled={pending || code.length !== 6}>
            {pending && <Spinner data-icon="inline-start" />}
            تأكيد الرقم
          </Button>
          <Button variant="link" onClick={() => { setSentTo(null); setCode(""); }}>تغيير الرقم</Button>
        </>
      ) : (
        <>
          <Field>
            <FieldLabel htmlFor="phone">رقم الهاتف</FieldLabel>
            <Input id="phone" value={raw} onChange={(e) => setRaw(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="091 234 5678" />
          </Field>
          <Field>
            <FieldLabel>أرسل الرمز عبر</FieldLabel>
            <ToggleGroup value={[channel]} onValueChange={(v) => v[0] && setChannel(v[0])} variant="outline" className="w-full">
              <ToggleGroupItem value="whatsapp" className="flex-1">واتساب</ToggleGroupItem>
              <ToggleGroupItem value="sms" className="flex-1">رسالة نصية</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Button size="lg" onClick={send} disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            أرسل الرمز
          </Button>
        </>
      )}
    </FieldGroup>
  );
}
