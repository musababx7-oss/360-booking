import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { StrikesAdmin } from "./strikes-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/strikes">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الإنذارات", "Strikes") };
}

export default function Page() {
  return <StrikesAdmin />;
}
