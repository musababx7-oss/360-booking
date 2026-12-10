import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { StaffAdmin } from "./staff-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/staff">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "موظفو الاستقبال", "Reception staff") };
}

export default function Page() {
  return <StaffAdmin />;
}
