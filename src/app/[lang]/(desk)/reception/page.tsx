import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { Desk } from "./desk";

export async function generateMetadata({ params }: PageProps<"/[lang]/reception">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الاستقبال", "Reception") };
}

export default function Page() {
  return <Desk />;
}
