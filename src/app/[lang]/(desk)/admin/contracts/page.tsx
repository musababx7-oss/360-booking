import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { ContractsAdmin } from "./contracts-admin";

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/contracts">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "العقد", "Contract") };
}

export default function Page() {
  return <ContractsAdmin />;
}
