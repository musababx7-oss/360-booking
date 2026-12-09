import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Suspense } from "react";
import { PayReturn } from "./pay-return";

export async function generateMetadata({ params }: PageProps<"/[lang]/pay/return">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "نتيجة الدفع", "Payment result") };
}

export default function Page() {
  return <Suspense><PayReturn /></Suspense>;
}
