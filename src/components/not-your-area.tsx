"use client";
import Link from "next/link";
import { useT } from "@/components/lang";
import { Button } from "@/components/ui/button";
import { homeOf } from "@/lib/roles";

const AREA: Record<string, { ar: string; en: string }> = {
  "/admin": { ar: "لوحة الإدارة", en: "the admin dashboard" },
  "/reception": { ar: "مكتب الاستقبال", en: "the reception desk" },
  "/me": { ar: "حسابي", en: "my account" },
};

/** Shown when a signed-in person opens a page that belongs to another role. */
export function NotYourArea({ role }: { role: string }) {
  const t = useT();
  const home = homeOf(role);
  const area = AREA[home];
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 p-12 text-center">
      <p className="text-lg">{t("هذه الصفحة ليست من صلاحيات حسابك.", "Your account can't open this page.")}</p>
      <Button nativeButton={false} render={<Link href={home} />}>{area ? t(`إلى ${area.ar}`, `Go to ${area.en}`) : t("الرئيسية", "Home")}</Button>
    </div>
  );
}
