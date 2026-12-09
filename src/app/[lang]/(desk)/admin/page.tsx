import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Overview } from "./overview";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الإدارة", "Admin") };
}

export default function Page() {
  return <Overview />;
}
