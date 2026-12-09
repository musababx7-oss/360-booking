"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOutIcon, MenuIcon, UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { LangSwitch, useLang, useT } from "@/components/lang";
import { authClient } from "@/lib/auth-client";
import { canBook } from "@/lib/roles";
import { cn } from "@/lib/utils";

const links = [
  { href: "/plans", ar: "الخطط", en: "Plans" },
  { href: "/book", ar: "احجز", en: "Book" },
  { href: "/me", ar: "حجوزاتي", en: "My bookings" },
  { href: "/me/pass", ar: "بطاقة الدخول", en: "Entry pass" },
];

export function SiteHeader() {
  const path = usePathname();
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const t = useT();
  const lang = useLang();

  async function signOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  const nav = (className: string) => (
    <nav className={className} aria-label={t("التنقل الرئيسي", "Main navigation")}>
      {[...(canBook(role) ? links : []), ...(role === "reception" ? [{ href: "/reception", ar: "الاستقبال", en: "Reception" }] : []),
        ...(role === "manager" ? [{ href: "/admin", ar: "الإدارة", en: "Admin" }] : [])].map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={path === l.href ? "page" : undefined}
          className={cn(
            "rounded-full px-4 py-2 text-sm font-bold transition-colors hover:bg-tint hover:text-brand-deep",
            path === l.href && "bg-tint text-brand-deep",
          )}
        >
          {t(l.ar, l.en)}
        </Link>
      ))}
    </nav>
  );

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="flex items-center gap-3" aria-label={t("فضاء 360، الصفحة الرئيسية", "360 Space, home")}>
          <Image src="/tanmia-logo.png" alt="" width={84} height={24} priority />
          <span className="hidden border-s ps-3 text-sm font-bold sm:inline">{t("فضاء 360", "360 Space")}</span>
        </Link>
        {nav("hidden items-center gap-1 md:flex")}
        <div className="flex items-center gap-2">
          <LangSwitch />
          {session ? (
            <Button variant="ghost" size="sm" onClick={signOut}>
              <LogOutIcon data-icon="inline-start" />
              {t("خروج", "Sign out")}
            </Button>
          ) : (
            <Button size="sm" nativeButton={false} render={<Link href="/login" />}>
              <UserIcon data-icon="inline-start" />
              {t("دخول", "Sign in")}
            </Button>
          )}
          <Sheet>
            <SheetTrigger render={<Button variant="ghost" size="icon" className="md:hidden" aria-label={t("القائمة", "Menu")} />}>
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side={lang === "ar" ? "right" : "left"}>
              <SheetHeader><SheetTitle>{t("فضاء 360", "360 Space")}</SheetTitle></SheetHeader>
              {nav("flex flex-col gap-1 px-4")}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const t = useT();
  return (
    <footer className="mt-24 bg-primary text-primary-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-10 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-lg font-bold">{t("فضاء 360", "360 Space")}</p>
        <div className="flex flex-col gap-1 text-sm font-light sm:text-end">
          <p>{t("مساحة عمل مشتركة من تنمية 360، بنغازي", "A coworking space by Tanmia 360, Benghazi")}</p>
          <p>{t("الرحبة (أرض بن علي)، بجوار الطريق الدائري الثالث، بجانب جامعة برنيق", "Alrahaba (Bin Ali Land), by the Third Ring Road, next to Berenice University")}</p>
        </div>
      </div>
    </footer>
  );
}
