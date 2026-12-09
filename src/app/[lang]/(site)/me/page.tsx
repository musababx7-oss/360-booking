import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { MemberOnly } from "@/components/member-only";
import { MePage } from "./me-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/me">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "حسابي", "My account") };
}

export default function Page() {
  return <MemberOnly><MePage /></MemberOnly>;
}
