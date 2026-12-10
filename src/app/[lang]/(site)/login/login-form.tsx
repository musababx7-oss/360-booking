"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { homeOf } from "@/lib/roles";
import { enterBlackHole } from "@/components/black-hole";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/components/lang";

/** Only same-site paths, so a crafted link cannot send the member elsewhere after signing in. */
const sameSite = (next: string | null) => !!next && next.startsWith("/") && !next.startsWith("//");
export const safeNext = (next: string | null) => (sameSite(next) ? next! : "/me");

export function LoginForm() {
  const router = useRouter();
  const t = useT();
  const asked = useSearchParams().get("next");
  const next = safeNext(asked);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const { data, error } = await authClient.signIn.email({ email: String(form.get("email")), password: String(form.get("password")) });
    setPending(false);
    if (error) return setError(t("البريد أو كلمة المرور غير صحيحة.", "Wrong email or password."));
    const role = (data?.user as { role?: string } | undefined)?.role;
    // Staff go to their own area; a manager is never sent to a member or desk page.
    const dest = role === "manager" && !next.startsWith("/admin") ? "/admin" : sameSite(asked) ? next : homeOf(role);
    // Load the member's page while the black hole swallows the sign-in scene, then go there.
    router.prefetch(dest);
    await enterBlackHole();
    router.push(dest);
    router.refresh();
  }

  return (
    <AuthCard space
      title={t("أهلًا بعودتك", "Welcome back")}
      description={t("سجّل الدخول لحجز مقعدك وإدارة اشتراكك.", "Log in to book your seat and manage your subscription.")}
      footer={<span>{t("ليس لديك حساب؟", "No account yet?")} <Link className="font-bold text-primary underline-offset-4 hover:underline" href={`/signup?next=${encodeURIComponent(next)}`}>{t("أنشئ حسابًا", "Sign up")}</Link></span>}
    >
      <form onSubmit={submit}>
        <FieldGroup>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <Field>
            <FieldLabel htmlFor="email">{t("البريد الإلكتروني", "Email")}</FieldLabel>
            <Input id="email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} enterKeyHint="next" dir="ltr" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">{t("كلمة المرور", "Password")}</FieldLabel>
            <Input id="password" name="password" type="password" autoComplete="current-password" enterKeyHint="go" dir="ltr" required />
            <Link className="self-start text-sm font-bold text-primary underline-offset-4 hover:underline" href="/forgot-password">{t("نسيت كلمة المرور؟", "Forgot your password?")}</Link>
          </Field>
          <Button type="submit" size="lg" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {t("دخول", "Log in")}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
