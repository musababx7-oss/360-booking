"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/components/lang";
import { safeNext } from "../login/login-form";

export function SignupForm() {
  const router = useRouter();
  const t = useT();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")).trim(),
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    setPending(false);
    if (error) {
      return setError(error.code === "USER_ALREADY_EXISTS" || error.status === 422
        ? t("هذا البريد مسجّل من قبل. سجّل الدخول بدلًا من ذلك.", "This email already has an account. Log in instead.")
        : t("تعذّر إنشاء الحساب. راجع البيانات وحاول مرة أخرى.", "We couldn't create your account. Check your details and try again."));
    }
    // Email and phone must be confirmed before the first booking.
    router.push(`/verify?next=${encodeURIComponent(next)}`);
  }

  return (
    <AuthCard space
      title={t("أنشئ حسابك", "Create your account")}
      description={t("بعدها نؤكد بريدك ورقم هاتفك برمز، ثم تحجز.", "Next we confirm your email and phone with a code, then you can book.")}
      footer={<span>{t("لديك حساب؟", "Have an account?")} <Link className="font-bold text-primary underline-offset-4 hover:underline" href={`/login?next=${encodeURIComponent(next)}`}>{t("سجّل الدخول", "Log in")}</Link></span>}
    >
      <form onSubmit={submit}>
        <FieldGroup>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <Field>
            <FieldLabel htmlFor="name">{t("الاسم الكامل", "Full name")}</FieldLabel>
            <Input id="name" name="name" autoComplete="name" autoCapitalize="words" enterKeyHint="next" required minLength={2} maxLength={100} />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">{t("البريد الإلكتروني", "Email")}</FieldLabel>
            <Input id="email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next" dir="ltr" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">{t("كلمة المرور", "Password")}</FieldLabel>
            <Input id="password" name="password" type="password" autoComplete="new-password" enterKeyHint="go" dir="ltr" required minLength={8} />
            <FieldDescription>{t("8 أحرف على الأقل.", "At least 8 characters.")}</FieldDescription>
          </Field>
          <Button type="submit" size="lg" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {t("إنشاء الحساب", "Create account")}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
