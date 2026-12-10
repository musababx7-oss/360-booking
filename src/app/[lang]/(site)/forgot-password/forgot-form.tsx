"use client";
// Forgot password: a 6-digit code by email (everyone, including reception and the manager) or by phone (members), then a new password.
import { useState } from "react";
import Link from "next/link";
import { CheckCircle2Icon } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { useT } from "@/components/lang";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { authClient } from "@/lib/auth-client";
import { Code, libyanPhone } from "../verify/verify-steps";

type Method = "email" | "phone";

export function ForgotForm() {
  const t = useT();
  const [method, setMethod] = useState<Method>("email");
  const [raw, setRaw] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function send() {
    const target = method === "phone" ? libyanPhone(raw) : raw.trim().toLowerCase();
    if (!target) return setError(t("اكتب رقم هاتف ليبيًا صحيحًا، مثل 091 234 5678.", "Enter a valid Libyan phone number, like 091 234 5678."));
    if (method === "email" && !target.includes("@")) return setError(t("اكتب بريدك الإلكتروني.", "Enter your email."));
    setPending(true);
    setError(null);
    const { error } = method === "phone"
      ? await authClient.phoneNumber.requestPasswordReset({ phoneNumber: target })
      : await authClient.emailOtp.requestPasswordReset({ email: target });
    setPending(false);
    if (error) return setError(t("تعذّر إرسال الرمز. حاول بعد قليل.", "We couldn't send the code. Try again in a moment."));
    setSentTo(target);
  }

  async function reset() {
    if (password.length < 8) return setError(t("كلمة المرور 8 أحرف على الأقل.", "The password needs at least 8 characters."));
    if (password !== again) return setError(t("كلمتا المرور غير متطابقتين.", "The two passwords do not match."));
    setPending(true);
    setError(null);
    const { error } = method === "phone"
      ? await authClient.phoneNumber.resetPassword({ phoneNumber: sentTo!, otp: code, newPassword: password })
      : await authClient.emailOtp.resetPassword({ email: sentTo!, otp: code, password });
    setPending(false);
    if (error) return setError(t("الرمز غير صحيح أو انتهت صلاحيته.", "The code is wrong or has expired."));
    setDone(true);
  }

  if (done) {
    return (
      <AuthCard space title={t("تم تغيير كلمة المرور", "Password changed")}>
        <div className="flex flex-col items-center gap-4 text-center">
          <CheckCircle2Icon className="size-12 text-success" aria-hidden />
          <p>{t("سجّل الدخول بكلمة المرور الجديدة. خرجت من الأجهزة الأخرى لأمان حسابك.", "Log in with your new password. You were signed out of other devices for your safety.")}</p>
          <Button size="lg" render={<Link href="/login" />} nativeButton={false}>{t("تسجيل الدخول", "Log in")}</Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard space
      title={t("نسيت كلمة المرور؟", "Forgot your password?")}
      description={sentTo ? undefined : t("نرسل لك رمزًا من 6 أرقام لتختار كلمة مرور جديدة.", "We'll send you a 6-digit code so you can choose a new password.")}
      footer={<Link className="font-bold text-primary underline-offset-4 hover:underline" href="/login">{t("العودة لتسجيل الدخول", "Back to log in")}</Link>}
    >
      <FieldGroup>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {sentTo ? (
          <>
            <p>
              {t("إن كان الحساب موجودًا أرسلنا رمزًا إلى", "If the account exists, we sent a code to")} <b dir="ltr">{sentTo}</b>.
            </p>
            <Field>
              <FieldLabel>{t("الرمز", "Code")}</FieldLabel>
              <Code value={code} onChange={setCode} />
              <FieldDescription>{t("صالح لمدة 10 دقائق.", "Valid for 10 minutes.")}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password">{t("كلمة المرور الجديدة", "New password")}</FieldLabel>
              <Input id="new-password" type="password" autoComplete="new-password" dir="ltr" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password-again">{t("أعد كتابة كلمة المرور", "Repeat the password")}</FieldLabel>
              <Input id="new-password-again" type="password" autoComplete="new-password" enterKeyHint="go" dir="ltr" value={again} onChange={(e) => setAgain(e.target.value)} />
            </Field>
            <Button size="lg" onClick={reset} disabled={pending || code.length !== 6 || !password}>
              {pending && <Spinner data-icon="inline-start" />}
              {t("غيّر كلمة المرور", "Change password")}
            </Button>
            <Button variant="link" onClick={() => { setSentTo(null); setCode(""); setError(null); }}>{t("لم يصلني الرمز", "I didn't get the code")}</Button>
          </>
        ) : (
          <>
            <ToggleGroup value={[method]} onValueChange={(v) => { if (v[0]) { setMethod(v[0] as Method); setRaw(""); setError(null); } }} variant="outline" className="w-full">
              <ToggleGroupItem value="email" className="flex-1">{t("بالبريد", "By email")}</ToggleGroupItem>
              <ToggleGroupItem value="phone" className="flex-1">{t("بالهاتف", "By phone")}</ToggleGroupItem>
            </ToggleGroup>
            <Field>
              <FieldLabel htmlFor="who">{method === "email" ? t("البريد الإلكتروني", "Email") : t("رقم الهاتف", "Phone number")}</FieldLabel>
              {method === "email"
                ? <Input id="who" value={raw} onChange={(e) => setRaw(e.target.value)} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} enterKeyHint="go" dir="ltr" />
                : <Input id="who" value={raw} onChange={(e) => setRaw(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="go" dir="ltr" placeholder="091 234 5678" />}
              {method === "phone" && <FieldDescription>{t("للأعضاء الذين أكّدوا رقم هاتفهم. الاستقبال والإدارة يستعملون البريد.", "For members who confirmed their phone. Reception and management use email.")}</FieldDescription>}
            </Field>
            <Button size="lg" onClick={send} disabled={pending || !raw.trim()}>
              {pending && <Spinner data-icon="inline-start" />}
              {t("أرسل الرمز", "Send code")}
            </Button>
          </>
        )}
      </FieldGroup>
    </AuthCard>
  );
}
