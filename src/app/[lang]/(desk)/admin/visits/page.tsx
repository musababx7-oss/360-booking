import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { VisitsAdmin } from "./visits-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/visits">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "مراجعة الزيارات", "Visit review") };
}

export default function Page() {
  return <VisitsAdmin />;
}
