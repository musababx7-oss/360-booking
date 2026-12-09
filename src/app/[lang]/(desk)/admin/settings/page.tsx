import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { SettingsAdmin } from "./settings-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/settings">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "الإعدادات والاسترداد", "Settings and refunds") };
}

export default function Page() {
  return <SettingsAdmin />;
}
