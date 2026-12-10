import { AssistantWidget } from "@/components/assistant/assistant-widget";
import { MemberDock, SiteFooter, SiteHeader } from "@/components/site-header";

export default function SiteLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
      <MemberDock />
      <AssistantWidget />
    </>
  );
}
