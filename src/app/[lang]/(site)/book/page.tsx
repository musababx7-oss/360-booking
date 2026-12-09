import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { MemberOnly } from "@/components/member-only";
import { BookPage } from "./book-page";

export async function generateMetadata({ params }: PageProps<"/[lang]/book">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "احجز", "Book") };
}

export default function Page() {
  return <MemberOnly><BookPage /></MemberOnly>;
}
