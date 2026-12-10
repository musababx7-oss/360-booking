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
import { useT } from "@/components/lang";
import { safeNext } from "../login/login-form";

type SessionUser = { email: string; emailVerified: boolean; phoneNumber?: string | null; phoneNumberVerified?: boolean; otpChannel?: string };

/** 091 234 5678, 0912345678, 218912345678 or +218912345678 → +218912345678; anything else → null. */
export function libyanPhone(raw: string) {
  const d = raw.replace(/\D/g, "");
  const local = d.startsWith("218") ? d.slice(3) : d.startsWith("0") ? d.slice(1) : d;
  return /^9[1-5]\d{7}$/.test(local) ? `+218${local}` : null;
}

export function Code({ value, onChange }: { value: string; onChange: (v: string) => void }) {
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
  const t = useT();
  const next = safeNext(useSearchParams().get("next"));
  const { data: session, isPending, refetch } = authClient.useSession();
  const user = session?.user as SessionUser | undefined;

  useEffect(() => {
    if (!isPending && !session) router.replace(`/login?next=${encodeURIComponent(`/verify?next=${next}`)}`);
  }, [isPending, session, router, next]);

  if (isPending || !user) return <AuthCard space title={t("تأكيد الحساب", "Verify your account")}><Skeleton className="h-40" /></AuthCard>;

  if (user.emailVerified && user.phoneNumberVerified) {
    return (
      <AuthCard space title={t("حسابك جاهز", "Your account is ready")}>
        <div className="flex flex-col items-center gap-4 text-center">
          <CheckCircle2Icon className="size-12 text-success" aria-hidden />
          <p>{t("تأكد بريدك ورقم هاتفك. يمكنك الحجز الآن.", "Your email and phone are verified. You can book now.")}</p>
          <Button size="lg" onClick={() => router.push(next)}>{t("متابعة", "Continue")}</Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard space title={t("تأكيد الحساب", "Verify your account")} description={t(`الخطوة ${user.emailVerified ? 2 : 1} من 2`, `Step ${user.emailVerified ? 2 : 1} of 2`)}>
      {user.emailVerified ? <PhoneStep user={user} onDone={refetch} /> : <EmailStep email={user.email} onDone={refetch} />}
    </AuthCard>
  );
}

function EmailStep({ email, onDone }: { email: string; onDone: () => void }) {
  const t = useT();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setPending(true);
    setError(null);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" });
    setPending(false);
    if (error) return setError(t("تعذّر إرسال الرمز. حاول بعد قليل.", "We couldn't send the code. Try again in a moment."));
    setSent(true);
  }

  async function verify() {
    setPending(true);
    setError(null);
    const { error } = await authClient.emailOtp.verifyEmail({ email, otp: code });
    setPending(false);
    if (error) return setError(t("الرمز غير صحيح أو انتهت صلاحيته.", "The code is wrong or has expired."));
    onDone();
  }

  return (
    <FieldGroup>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <p>{t("نرسل رمزًا من 6 أرقام إلى", "We'll send a 6-digit code to")} <b dir="ltr">{email}</b>.</p>
      {sent ? (
        <>
          <Field>
            <FieldLabel>{t("الرمز", "Code")}</FieldLabel>
            <Code value={code} onChange={setCode} />
            <FieldDescription>{t("صالح لمدة 10 دقائق.", "Valid for 10 minutes.")}</FieldDescription>
          </Field>
          <Button size="lg" onClick={verify} disabled={pending || code.length !== 6}>
            {pending && <Spinner data-icon="inline-start" />}
            {t("تأكيد البريد", "Verify email")}
          </Button>
          <Button variant="link" onClick={send} disabled={pending}>{t("أعد إرسال الرمز", "Resend code")}</Button>
        </>
      ) : (
        <Button size="lg" onClick={send} disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          {t("أرسل الرمز", "Send code")}
        </Button>
      )}
    </FieldGroup>
  );
}

function PhoneStep({ user, onDone }: { user: SessionUser; onDone: () => void }) {
  const t = useT();
  const [raw, setRaw] = useState(user.phoneNumber ?? "");
  const [channel, setChannel] = useState(user.otpChannel === "sms" ? "sms" : "whatsapp");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const phone = libyanPhone(raw);
    if (!phone) return setError(t("اكتب رقم هاتف ليبيًا صحيحًا، مثل 091 234 5678.", "Enter a valid Libyan phone number, like 091 234 5678."));
    setPending(true);
    setError(null);
    // The code goes by the channel saved on the account, so save the choice first.
    await authClient.updateUser({ otpChannel: channel } as Record<string, string>);
    const { error } = await authClient.phoneNumber.sendOtp({ phoneNumber: phone });
    setPending(false);
    if (error) return setError(t("تعذّر إرسال الرمز. تأكد من الرقم وحاول بعد قليل.", "We couldn't send the code. Check the number and try again in a moment."));
    setSentTo(phone);
  }

  async function verify() {
    setPending(true);
    setError(null);
    const { error } = await authClient.phoneNumber.verify({ phoneNumber: sentTo!, code, updatePhoneNumber: true });
    setPending(false);
    if (error) return setError(error.code === "PHONE_NUMBER_EXIST" ? t("هذا الرقم مسجّل في حساب آخر.", "This number is already on another account.") : t("الرمز غير صحيح أو انتهت صلاحيته.", "The code is wrong or has expired."));
    onDone();
  }

  return (
    <FieldGroup>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {sentTo ? (
        <>
          <p>{t("أرسلنا رمزًا إلى", "We sent a code to")} <b dir="ltr">{sentTo}</b> {t("عبر", "by")} {channel === "sms" ? t("رسالة نصية", "SMS") : t("واتساب", "WhatsApp")}.</p>
          <Field>
            <FieldLabel>{t("الرمز", "Code")}</FieldLabel>
            <Code value={code} onChange={setCode} />
          </Field>
          <Button size="lg" onClick={verify} disabled={pending || code.length !== 6}>
            {pending && <Spinner data-icon="inline-start" />}
            {t("تأكيد الرقم", "Verify number")}
          </Button>
          <Button variant="link" onClick={() => { setSentTo(null); setCode(""); }}>{t("تغيير الرقم", "Change number")}</Button>
        </>
      ) : (
        <>
          <Field>
            <FieldLabel htmlFor="phone">{t("رقم الهاتف", "Phone number")}</FieldLabel>
            <Input id="phone" value={raw} onChange={(e) => setRaw(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="done" dir="ltr" placeholder="091 234 5678" />
          </Field>
          <Field>
            <FieldLabel>{t("أرسل الرمز عبر", "Send the code by")}</FieldLabel>
            <ToggleGroup value={[channel]} onValueChange={(v) => v[0] && setChannel(v[0])} variant="outline" className="w-full">
              <ToggleGroupItem value="whatsapp" className="flex-1">{t("واتساب", "WhatsApp")}</ToggleGroupItem>
              <ToggleGroupItem value="sms" className="flex-1">{t("رسالة نصية", "SMS")}</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Button size="lg" onClick={send} disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {t("أرسل الرمز", "Send code")}
          </Button>
        </>
      )}
    </FieldGroup>
  );
}
