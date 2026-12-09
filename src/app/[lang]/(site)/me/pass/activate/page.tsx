import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { MemberOnly } from "@/components/member-only";
import { Suspense } from "react";
import { Activate } from "./activate";

export async function generateMetadata({ params }: PageProps<"/[lang]/me/pass/activate">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "تفعيل الهاتف للحضور", "Activate your phone") };
}

export default function Page() {
  return <MemberOnly><Suspense><Activate /></Suspense></MemberOnly>;
}
