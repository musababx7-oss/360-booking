import type { Metadata } from "next";
import { Alexandria } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

// Alexandria is the Tanmia 360 typeface (tanmia360.org), for Arabic and Latin.
const alexandria = Alexandria({ variable: "--font-sans", subsets: ["arabic", "latin"], weight: ["300", "400", "700"] });

export const metadata: Metadata = {
  title: { default: "فضاء 360", template: "%s · فضاء 360" },
  description: "احجز مقعدك أو قاعة اجتماعات في فضاء 360، مساحة العمل المشتركة من تنمية 360 في بنغازي.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl" data-theme="tanmia" className={alexandria.variable}>
      <body className="min-h-dvh">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster position="top-center" dir="rtl" />
      </body>
    </html>
  );
}
