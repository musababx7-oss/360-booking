"use client";
import { CheckIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { money } from "@/lib/format";
import type { Plan } from "@/lib/types";

/** What a plan includes, in the words a member reads. Every value comes from the plan the manager set. */
export function planFeatures(p: Plan) {
  const f: string[] = [p.kind === "daily" ? "مقعد ليوم واحد" : `مقعد كل يوم لمدة ${p.durationDays} يومًا`];
  if (p.includesDesk) f.push("مكتب ثابت خاص بك");
  else if (p.deskAddonPrice !== null) f.push(`مكتب ثابت بإضافة ${money(p.deskAddonPrice)}`);
  if (p.roomMinutesQuota > 0) f.push(`${p.roomMinutesQuota / 60} ساعة في قاعات الاجتماعات`);
  if (p.printPagesQuota > 0) f.push(`${p.printPagesQuota} صفحة طباعة`);
  if (p.includesLocker) f.push("خزانة خاصة");
  if (p.internetMbps) f.push(`إنترنت ${p.internetMbps} ميغابت`);
  return f;
}

export function PlanCard({ plan, action }: { plan: Plan; action?: React.ReactNode }) {
  return (
    <Card className="h-full shadow-soft">
      <CardHeader>
        <CardTitle className="text-xl">{plan.name}</CardTitle>
        <CardDescription>{plan.kind === "daily" ? "يومي" : "شهري"}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <p className="text-4xl font-bold">
          {plan.price.toLocaleString("en")}{" "}
          <span className="text-sm font-normal text-muted-foreground">د.ل {plan.kind === "daily" ? "/ يوم" : "/ شهر"}</span>
        </p>
        <ul className="flex flex-col gap-2 font-light">
          {planFeatures(plan).map((f) => (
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
