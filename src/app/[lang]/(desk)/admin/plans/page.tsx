import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { PlansAdmin } from "./plans-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/plans">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الخطط والأسعار", "Plans and prices") };
}

export default function Page() {
  return <PlansAdmin />;
}
