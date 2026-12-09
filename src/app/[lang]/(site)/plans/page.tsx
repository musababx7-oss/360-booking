import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Suspense } from "react";
import { PlansPage } from "./plans-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/plans">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الخطط والأسعار", "Plans and prices") };
}

export default function Page() {
  return <Suspense><PlansPage /></Suspense>;
}
