import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { SpacesAdmin } from "./spaces-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/spaces">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "المقاعد والقاعات", "Seats and rooms") };
}

export default function Page() {
  return <SpacesAdmin />;
}
