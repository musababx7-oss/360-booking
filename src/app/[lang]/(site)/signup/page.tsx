import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Suspense } from "react";
import { SignupForm } from "./signup-form";

export async function generateMetadata({ params }: PageProps<"/[lang]/signup">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "إنشاء حساب", "Sign up") };
}

export default function SignupPage() {
  return <Suspense><SignupForm /></Suspense>;
}
