import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { HoursAdmin } from "./hours-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/hours">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الدوام والعطل", "Hours and holidays") };
}

export default function Page() {
  return <HoursAdmin />;
}
