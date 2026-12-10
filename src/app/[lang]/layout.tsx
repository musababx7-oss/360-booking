import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Alexandria } from "next/font/google";
import { LangProvider } from "@/components/lang";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { dirOf, isLang, LANGS, tr } from "@/lib/i18n";
import "../globals.css";

// Alexandria is the Tanmia 360 typeface (tanmia360.org), for Arabic and Latin.
const alexandria = Alexandria({ variable: "--font-sans", subsets: ["arabic", "latin"], weight: ["300", "400", "700"] });

// Phones: the page may run under the notch and the home bar (viewport-fit=cover); the header, the member dock and the
// footer pad themselves with env(safe-area-inset-*). The browser bar matches the white header.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffffff" };

export const generateStaticParams = () => LANGS.map((lang) => ({ lang }));

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  const l = isLang(lang) ? lang : "ar";
  const name = tr(l, "فضاء 360", "360 Space");
  return {
    title: { default: name, template: `%s · ${name}` },
    description: tr(l, "احجز مقعدك أو قاعة اجتماعات في فضاء 360، مساحة العمل المشتركة من تنمية 360 في بنغازي.",
      "Book your seat or a meeting room at 360 Space, the coworking space by Tanmia 360 in Benghazi."),
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const dir = dirOf(lang);
  return (
    <html lang={lang} dir={dir} data-theme="tanmia" className={alexandria.variable}>
      <body className="min-h-dvh">
        <LangProvider lang={lang}>
          <TooltipProvider>{children}</TooltipProvider>
        </LangProvider>
        <Toaster position="top-center" dir={dir} />
      </body>
    </html>
  );
}
