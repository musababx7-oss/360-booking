import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { MemberOnly } from "@/components/member-only";
import { PassPage } from "./pass-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/me/pass">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "بطاقة الدخول", "Entry pass") };
}

export default function Page() {
  return <MemberOnly><PassPage /></MemberOnly>;
}
