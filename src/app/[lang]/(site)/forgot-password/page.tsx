import type { Metadata } from "next";
import { isLang, tr } from "@/lib/i18n";
import { ForgotForm } from "./forgot-form";

export async function generateMetadata({ params }: PageProps<"/[lang]/forgot-password">): Promise<Metadata> {
  const { lang } = await params;
  return { title: tr(isLang(lang) ? lang : "ar", "نسيت كلمة المرور", "Forgot password") };
}

export default function Page() {
  return <ForgotForm />;
}
