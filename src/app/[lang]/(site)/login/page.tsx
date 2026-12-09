import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export async function generateMetadata({ params }: PageProps<"/[lang]/login">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "تسجيل الدخول", "Log in") };
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
