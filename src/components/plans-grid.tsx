"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Stagger, StaggerItem } from "@/components/motion";
import { useT } from "@/components/lang";
import { PlanCard } from "@/components/plan-card";
import { api, errorText } from "@/lib/api";
import type { Plan } from "@/lib/types";

/** The active plans as cards, each with the action the caller gives. */
export function PlansGrid({ action }: { action: (p: Plan) => React.ReactNode }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Plan[]>("/plans").then(setPlans, (e) => setError(errorText(e)));
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (!plans) {
    return (
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-80 rounded-lg" />)}
      </div>
    );
  }
  return (
    <Stagger className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {plans.filter((p) => p.active).map((p) => (
        <StaggerItem key={p.id} className="h-full">
          <PlanCard plan={p} action={action(p)} />
        </StaggerItem>
      ))}
    </Stagger>
  );
}

/** The home page's plan list: each card links to buying that plan. */
export function HomePlans() {
  const t = useT();
  return (
    <PlansGrid action={(p) => (
      <Button className="w-full" variant="outline" nativeButton={false} render={<Link href={`/plans?plan=${p.id}`} />}>{t(`اختر ${p.name}`, `Choose ${p.name}`)}</Button>
    )} />
  );
}
