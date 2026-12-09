import { AssistantWidget } from "@/components/assistant/assistant-widget";
import { SiteFooter, SiteHeader } from "@/components/site-header";

export default function SiteLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
      <AssistantWidget />
    </>
  );
}
