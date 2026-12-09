import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { MemberOnly } from "@/components/member-only";
import { Suspense } from "react";
import { Tap } from "./tap";

export async function generateMetadata({ params }: PageProps<"/[lang]/t">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "تسجيل الحضور", "Check in") };
}

export default function Page() {
  return <MemberOnly><Suspense><Tap /></Suspense></MemberOnly>;
}
