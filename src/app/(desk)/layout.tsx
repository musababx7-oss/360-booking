import Image from "next/image";
import Link from "next/link";

// The staff side: a plain bar, no marketing footer.
export default function DeskLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Link href="/" aria-label="فضاء 360، الصفحة الرئيسية"><Image src="/tanmia-logo.png" alt="" width={36} height={36} /></Link>
          <span className="font-bold">فضاء 360 · فريق العمل</span>
        </div>
      </header>
      <main id="main" className="min-h-[calc(100dvh-3.5rem)] bg-muted/40">{children}</main>
    </>
  );
}
