import Link from "next/link";
import { Button } from "@/components/ui/button";
import { homeOf } from "@/lib/roles";

const AREA: Record<string, string> = { "/admin": "لوحة الإدارة", "/reception": "مكتب الاستقبال", "/me": "حسابي" };

/** Shown when a signed-in person opens a page that belongs to another role. */
export function NotYourArea({ role }: { role: string }) {
  const home = homeOf(role);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 p-12 text-center">
      <p className="text-lg">هذه الصفحة ليست من صلاحيات حسابك.</p>
      <Button nativeButton={false} render={<Link href={home} />}>إلى {AREA[home]}</Button>
    </div>
  );
}
