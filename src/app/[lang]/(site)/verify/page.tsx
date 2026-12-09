import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Suspense } from "react";
import { VerifySteps } from "./verify-steps";

export async function generateMetadata({ params }: PageProps<"/[lang]/verify">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "تأكيد الحساب", "Verify your account") };
}

export default function VerifyPage() {
  return <Suspense><VerifySteps /></Suspense>;
}
