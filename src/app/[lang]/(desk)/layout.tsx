import Image from "next/image";
import Link from "next/link";
import { AssistantWidget } from "@/components/assistant/assistant-widget";
import { LangSwitch } from "@/components/lang";
import { isLang, tr } from "@/lib/i18n";

// The staff side: a plain bar, no marketing footer.
export default async function DeskLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang: raw } = await params;
  const lang = isLang(raw) ? raw : "ar";
  return (
    <>
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Link href="/" aria-label={tr(lang, "فضاء 360، الصفحة الرئيسية", "360 Space, home")}><Image src="/tanmia-logo.png" alt="" width={36} height={36} /></Link>
          <span className="font-bold">{tr(lang, "فضاء 360 · فريق العمل", "360 Space · Staff")}</span>
          <LangSwitch className="ms-auto" />
        </div>
      </header>
      <main id="main" className="min-h-[calc(100dvh-3.5rem)] bg-muted/40">{children}</main>
      <AssistantWidget />
    </>
  );
}
