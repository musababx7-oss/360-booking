"use client";
// The manager's area: a side menu, and only managers get in.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClockIcon, FileTextIcon, GaugeIcon, LayoutGridIcon, ShieldAlertIcon, SlidersHorizontalIcon, TagsIcon, UserCheckIcon, UsersIcon } from "lucide-react";
import { useT } from "@/components/lang";
import { NotYourArea } from "@/components/not-your-area";
import { useMe } from "@/components/use-me";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/admin", ar: "نظرة عامة", en: "Overview", icon: GaugeIcon },
  { href: "/admin/plans", ar: "الخطط والأسعار", en: "Plans and prices", icon: TagsIcon },
  { href: "/admin/spaces", ar: "المقاعد والقاعات", en: "Seats and rooms", icon: LayoutGridIcon },
  { href: "/admin/hours", ar: "الدوام والعطل", en: "Hours and holidays", icon: CalendarClockIcon },
  { href: "/admin/settings", ar: "الإعدادات والاسترداد", en: "Settings and refunds", icon: SlidersHorizontalIcon },
  { href: "/admin/staff", ar: "موظفو الاستقبال", en: "Reception staff", icon: UsersIcon },
  { href: "/admin/contracts", ar: "العقد", en: "Contract", icon: FileTextIcon },
  { href: "/admin/visits", ar: "مراجعة الزيارات", en: "Visit review", icon: UserCheckIcon },
  { href: "/admin/strikes", ar: "الإنذارات", en: "Strikes", icon: ShieldAlertIcon },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  const path = usePathname();
  const t = useT();
  // The page always renders (its own loading state covers the wait); another role sees only the way back.
  if (me && me.role !== "manager") return <NotYourArea role={me.role} />;
  return (
    <div className="mx-auto grid max-w-7xl gap-6 p-4 md:grid-cols-[14rem_1fr] md:p-6">
      <nav aria-label={t("قائمة الإدارة", "Admin menu")} className="flex gap-1 overflow-x-auto md:flex-col">
        {NAV.map(({ href, ar, en, icon: Icon }) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
            className={cn("flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold hover:bg-tint hover:text-brand-deep",
              path === href && "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground")}>
            <Icon className="size-4" aria-hidden />{t(ar, en)}
          </Link>
        ))}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Page title with an optional action on the side. */
export function AdminTitle({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl">{title}</h1>
        {description && <p className="font-light text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}
