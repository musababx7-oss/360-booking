"use client";
import { CheckIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useFormat, useT } from "@/components/lang";
import type { Plan } from "@/lib/types";

/** What a plan includes, in the words a member reads. Every value comes from the plan the manager set. */
export function planFeatures(p: Plan, t: (ar: string, en: string) => string, money: (n: number) => string) {
  const hours = p.roomMinutesQuota / 60;
  const f: string[] = [p.kind === "daily"
    ? t("مقعد ليوم واحد", "A seat for one day")
    : t(`مقعد كل يوم لمدة ${p.durationDays} يومًا`, `A seat every day for ${p.durationDays} day${p.durationDays === 1 ? "" : "s"}`)];
  if (p.includesDesk) f.push(t("مكتب ثابت خاص بك", "Your own fixed desk"));
  else if (p.deskAddonPrice !== null) f.push(t(`مكتب ثابت بإضافة ${money(p.deskAddonPrice)}`, `Fixed desk for ${money(p.deskAddonPrice)} extra`));
  if (p.roomMinutesQuota > 0) f.push(t(`${hours} ساعة في قاعات الاجتماعات`, `${hours} hour${hours === 1 ? "" : "s"} in meeting rooms`));
  if (p.printPagesQuota > 0) f.push(t(`${p.printPagesQuota} صفحة طباعة`, `${p.printPagesQuota} printed page${p.printPagesQuota === 1 ? "" : "s"}`));
  if (p.includesLocker) f.push(t("خزانة خاصة", "Private locker"));
  if (p.internetMbps) f.push(t(`إنترنت ${p.internetMbps} ميغابت`, `${p.internetMbps} Mbps internet`));
  return f;
}

export function PlanCard({ plan, action }: { plan: Plan; action?: React.ReactNode }) {
  const t = useT();
  const { money } = useFormat();
  return (
    <Card className="h-full shadow-soft">
      <CardHeader>
        <CardTitle className="text-xl">{plan.name}</CardTitle>
        <CardDescription>{plan.kind === "daily" ? t("يومي", "Daily") : t("شهري", "Monthly")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <p className="text-4xl font-bold">
          {plan.price.toLocaleString("en")}{" "}
          <span className="text-sm font-normal text-muted-foreground">{plan.kind === "daily" ? t("د.ل / يوم", "LYD / day") : t("د.ل / شهر", "LYD / month")}</span>
        </p>
        <ul className="flex flex-col gap-2 font-light">
          {planFeatures(plan, t, money).map((f) => (
            <li key={f} className="flex items-start gap-2">
              <CheckIcon className="mt-1 size-4 shrink-0 text-primary" aria-hidden />
              {f}
            </li>
          ))}
        </ul>
      </CardContent>
      {action && <CardFooter>{action}</CardFooter>}
    </Card>
  );
}
