"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarPlusIcon, LayersIcon, LogOutIcon, MenuIcon, QrCodeIcon, TicketIcon, UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { LangSwitch, useLang, useT } from "@/components/lang";
import { authClient } from "@/lib/auth-client";
import { canBook } from "@/lib/roles";
import { cn } from "@/lib/utils";

const links = [
  { href: "/plans", ar: "الخطط", en: "Plans", icon: LayersIcon },
  { href: "/book", ar: "احجز", en: "Book", icon: CalendarPlusIcon },
  { href: "/me", ar: "حجوزاتي", en: "My bookings", icon: TicketIcon },
  { href: "/me/pass", ar: "بطاقة الدخول", en: "Entry pass", short: { ar: "البطاقة", en: "Pass" }, icon: QrCodeIcon },
];

export function SiteHeader() {
  const path = usePathname();
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const t = useT();
  const lang = useLang();
  // The phone menu closes as soon as a link is tapped, so the new page is not hidden behind it.
  const [menuOpen, setMenuOpen] = useState(false);

  async function signOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  const nav = (className: string, linkClass: string) => (
    <nav className={className} aria-label={t("التنقل الرئيسي", "Main navigation")}>
      {[...(canBook(role) ? links : []), ...(role === "reception" ? [{ href: "/reception", ar: "الاستقبال", en: "Reception" }] : []),
        ...(role === "manager" ? [{ href: "/admin", ar: "الإدارة", en: "Admin" }] : [])].map((l) => (
        <Link
          key={l.href}
          href={l.href}
          onClick={() => setMenuOpen(false)}
          aria-current={path === l.href ? "page" : undefined}
          className={cn(
            "rounded-full px-4 font-bold transition-colors hover:bg-tint hover:text-brand-deep active:bg-tint",
            linkClass,
            path === l.href && "bg-tint text-brand-deep",
          )}
        >
          {t(l.ar, l.en)}
        </Link>
      ))}
    </nav>
  );

  return (
    <header className="sticky top-0 z-40 border-b bg-background pt-[env(safe-area-inset-top)] md:bg-background/90 md:backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4">
        <Link href="/" className="flex min-h-11 shrink-0 items-center gap-3" aria-label={t("فضاء 360، الصفحة الرئيسية", "360 Space, home")}>
          <Image src="/tanmia-logo.png" alt="" width={84} height={24} priority />
          <span className="hidden border-s ps-3 text-sm font-bold sm:inline">{t("فضاء 360", "360 Space")}</span>
        </Link>
        {nav("hidden items-center gap-1 md:flex", "py-2 text-sm")}
        <div className="flex items-center gap-1 sm:gap-2">
          <LangSwitch className="max-md:min-h-11 max-md:px-2.5" />
          {session ? (
            <Button variant="ghost" size="sm" className="max-md:h-11" onClick={signOut}>
              <LogOutIcon data-icon="inline-start" />
              {t("خروج", "Sign out")}
            </Button>
          ) : (
            <Button size="sm" className="max-md:h-11" nativeButton={false} render={<Link href="/login" />}>
              <UserIcon data-icon="inline-start" />
              {t("دخول", "Sign in")}
            </Button>
          )}
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger render={<Button variant="ghost" size="icon" className="max-md:size-11 md:hidden" aria-label={t("القائمة", "Menu")} />}>
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side={lang === "ar" ? "right" : "left"} className="pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
              <SheetHeader><SheetTitle>{t("فضاء 360", "360 Space")}</SheetTitle></SheetHeader>
              {nav("flex flex-col gap-1 px-4", "flex min-h-12 items-center text-base")}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

/** Phones, signed-in members: the four places they use most, one tap away at the bottom of the screen (daisyUI dock).
 *  The end side is left free for the assistant button, which sits fixed in that corner. */
export function MemberDock() {
  const path = usePathname();
  const t = useT();
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session || !canBook(role) || role === "reception") return null;
  return (
    <>
      {/* Room under the footer so the dock never hides its last line; red like the footer it continues. */}
      <div aria-hidden className="h-[calc(4rem+env(safe-area-inset-bottom))] bg-primary md:hidden" />
      <nav aria-label={t("اختصارات العضو", "Member shortcuts")}
        className="d-dock z-40 border-t bg-background pe-[5.75rem] text-muted-foreground shadow-[0_-4px_16px_rgb(0_0_0/0.06)] md:hidden">
        {links.map((l) => {
          const active = path === l.href;
          return (
            <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}
              className={cn("min-w-0 touch-manipulation transition-colors active:bg-tint", active && "text-primary")}>
              <l.icon className="size-5" aria-hidden />
              <span className="d-dock-label max-w-full truncate font-bold">{"short" in l && l.short ? t(l.short.ar, l.short.en) : t(l.ar, l.en)}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

export function SiteFooter() {
  const t = useT();
  return (
    <footer className="mt-24 bg-primary text-primary-foreground">
      {/* On phones the bottom padding leaves room for the assistant button in the corner. */}
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 pt-10 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between md:pb-10">
        <p className="text-lg font-bold">{t("فضاء 360", "360 Space")}</p>
        <div className="flex flex-col gap-1 text-sm font-light sm:text-end">
          <p>{t("مساحة عمل مشتركة من تنمية 360، بنغازي", "A coworking space by Tanmia 360, Benghazi")}</p>
          <p>{t("الرحبة (أرض بن علي)، بجوار الطريق الدائري الثالث، بجانب جامعة برنيق", "Alrahaba (Bin Ali Land), by the Third Ring Road, next to Berenice University")}</p>
        </div>
      </div>
    </footer>
  );
}
