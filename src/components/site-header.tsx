"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOutIcon, MenuIcon, UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { authClient } from "@/lib/auth-client";
import { canBook } from "@/lib/roles";
import { cn } from "@/lib/utils";

const links = [
  { href: "/plans", label: "الخطط" },
  { href: "/book", label: "احجز" },
  { href: "/me", label: "حجوزاتي" },
  { href: "/me/pass", label: "بطاقة الدخول" },
];

export function SiteHeader() {
  const path = usePathname();
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;

  async function signOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  const nav = (className: string) => (
    <nav className={className} aria-label="التنقل الرئيسي">
      {[...(canBook(role) ? links : []), ...(role === "reception" ? [{ href: "/reception", label: "الاستقبال" }] : []),
        ...(role === "manager" ? [{ href: "/admin", label: "الإدارة" }] : [])].map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={path === l.href ? "page" : undefined}
          className={cn(
            "rounded-full px-4 py-2 text-sm font-bold transition-colors hover:bg-tint hover:text-brand-deep",
            path === l.href && "bg-tint text-brand-deep",
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="flex items-center gap-3" aria-label="فضاء 360، الصفحة الرئيسية">
          <Image src="/tanmia-logo.png" alt="" width={84} height={24} priority />
          <span className="hidden border-s ps-3 text-sm font-bold sm:inline">فضاء 360</span>
        </Link>
        {nav("hidden items-center gap-1 md:flex")}
        <div className="flex items-center gap-2">
          {session ? (
            <Button variant="ghost" size="sm" onClick={signOut}>
              <LogOutIcon data-icon="inline-start" />
              خروج
            </Button>
          ) : (
            <Button size="sm" nativeButton={false} render={<Link href="/login" />}>
              <UserIcon data-icon="inline-start" />
              دخول
            </Button>
          )}
          <Sheet>
            <SheetTrigger render={<Button variant="ghost" size="icon" className="md:hidden" aria-label="القائمة" />}>
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader><SheetTitle>فضاء 360</SheetTitle></SheetHeader>
              {nav("flex flex-col gap-1 px-4")}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-24 bg-primary text-primary-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-10 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-lg font-bold">فضاء 360</p>
        <p className="text-sm font-light">مساحة عمل مشتركة من تنمية 360، بنغازي</p>
      </div>
    </footer>
  );
}
