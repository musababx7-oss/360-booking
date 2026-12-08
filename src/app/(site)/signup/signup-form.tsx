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
import { safeNext } from "../login/login-form";

export function SignupForm() {
  const router = useRouter();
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
        ? "هذا البريد مسجّل من قبل. سجّل الدخول بدلًا من ذلك."
        : "تعذّر إنشاء الحساب. راجع البيانات وحاول مرة أخرى.");
    }
    // Email and phone must be confirmed before the first booking.
    router.push(`/verify?next=${encodeURIComponent(next)}`);
  }

  return (
    <AuthCard
      title="أنشئ حسابك"
      description="بعدها نؤكد بريدك ورقم هاتفك برمز، ثم تحجز."
      footer={<span>لديك حساب؟ <Link className="font-bold text-primary underline-offset-4 hover:underline" href={`/login?next=${encodeURIComponent(next)}`}>سجّل الدخول</Link></span>}
    >
      <form onSubmit={submit}>
        <FieldGroup>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <Field>
            <FieldLabel htmlFor="name">الاسم الكامل</FieldLabel>
            <Input id="name" name="name" autoComplete="name" required minLength={2} maxLength={100} />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">البريد الإلكتروني</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="email" dir="ltr" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">كلمة المرور</FieldLabel>
            <Input id="password" name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={8} />
            <FieldDescription>8 أحرف على الأقل.</FieldDescription>
          </Field>
          <Button type="submit" size="lg" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            إنشاء الحساب
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
