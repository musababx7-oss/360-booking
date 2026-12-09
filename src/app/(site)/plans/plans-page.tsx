"use client";
// Buying a plan: start date, desk if the plan has one, the contract, then payment.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { FadeUp } from "@/components/motion";
import { PayPanel } from "@/components/pay-panel";
import { PlansGrid } from "@/components/plans-grid";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ApiError, api, errorText } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { canBook } from "@/lib/roles";
import { money } from "@/lib/format";
import { useToday } from "@/components/use-today";
import type { Contract, Plan, Space, Subscription } from "@/lib/types";

export function PlansPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: session } = authClient.useSession();
  const [plans, setPlans] = useState<Plan[]>([]);
  // undefined: follow ?plan= from the link; null: closed; otherwise the plan picked here.
  const [chosenId, setChosenId] = useState<string | null | undefined>(undefined);
  const wanted = chosenId === undefined ? params.get("plan") : chosenId;
  const chosen = plans.find((p) => p.id === wanted) ?? null;

  useEffect(() => { api<Plan[]>("/plans").then(setPlans, () => {}); }, []);

  function choose(p: Plan) {
    if (!session) return router.push(`/login?next=${encodeURIComponent(`/plans?plan=${p.id}`)}`);
    if (!canBook((session.user as { role?: string }).role)) return toast.error("حساب المدير لا يشتري الخطط ولا يحجز.");
    setChosenId(p.id);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <FadeUp className="mb-10 flex flex-col gap-2">
        <h1 className="text-4xl">الخطط والأسعار</h1>
        <p className="max-w-2xl font-light text-muted-foreground">اختر خطة يومية أو شهرية. بعد الشراء ادفع إلكترونيًا أو نقدًا في الاستقبال، ثم احجز مقعدك.</p>
      </FadeUp>
      <PlansGrid action={(p) => <Button className="w-full" onClick={() => choose(p)}>اشترِ {p.name}</Button>} />
      <Dialog open={!!chosen} onOpenChange={(o) => !o && setChosenId(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          {chosen && <BuyPlan plan={chosen} onDone={() => router.push("/me")} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BuyPlan({ plan, onDone }: { plan: Plan; onDone: () => void }) {
  // The date starts as today in the browser; while the page is prerendered there is no date yet.
  const today = useToday();
  const [pickedStartDate, setStartDate] = useState<string | null>(null);
  const startDate = pickedStartDate ?? today ?? "";
  const [desks, setDesks] = useState<Space[]>([]);
  const [deskId, setDeskId] = useState<string>("");
  const [contract, setContract] = useState<Contract | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ text: string; verify?: boolean } | null>(null);
  const [sub, setSub] = useState<Subscription | null>(null);

  const deskOffered = plan.includesDesk || plan.deskAddonPrice !== null;
  const price = useMemo(() => plan.price + (!plan.includesDesk && deskId && plan.deskAddonPrice ? plan.deskAddonPrice : 0), [plan, deskId]);

  useEffect(() => {
    api<Contract>("/contracts/current").then(setContract, (e) => setError({ text: errorText(e) }));
    if (deskOffered) api<Space[]>("/spaces").then((s) => setDesks(s.filter((x) => x.kind === "desk")), () => {});
  }, [deskOffered]);

  async function buy() {
    setPending(true);
    setError(null);
    try {
      setSub(await api<Subscription>("/subscriptions", {
        body: { planId: plan.id, startDate, deskSpaceId: deskId || undefined, acceptContract: true, contractVersionId: contract?.id },
      }));
    } catch (e) {
      setError({ text: errorText(e), verify: e instanceof ApiError && e.code === "not_verified" });
    } finally {
      setPending(false);
    }
  }

  if (sub) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>بقي الدفع</DialogTitle>
          <DialogDescription>حُجز اشتراك {plan.name} لك. يُفعّل بعد الدفع.</DialogDescription>
        </DialogHeader>
        <PayPanel target={{ subscriptionId: sub.id }} amount={sub.pricePaid} onPaid={onDone} />
        <Button variant="link" onClick={onDone}>سأدفع في الاستقبال</Button>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>اشتراك {plan.name}</DialogTitle>
        <DialogDescription>{money(price)} {plan.kind === "daily" ? "ليوم واحد" : `لمدة ${plan.durationDays} يومًا`}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              {error.text} {error.verify && <Link className="font-bold underline" href="/verify?next=/plans">أكّد الآن</Link>}
            </AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="start">{plan.kind === "daily" ? "اليوم" : "يبدأ في"}</FieldLabel>
          <Input id="start" type="date" min={today ?? undefined} value={startDate} onChange={(e) => setStartDate(e.target.value)} dir="ltr" />
        </Field>
        {deskOffered && (
          <Field>
            <FieldLabel>المكتب الثابت</FieldLabel>
            <Select value={deskId} onValueChange={(v) => setDeskId(v ?? "")}>
              <SelectTrigger className="w-full"><SelectValue placeholder={plan.includesDesk ? "اختر مكتبك" : "بدون مكتب ثابت"} /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {!plan.includesDesk && <SelectItem value="">بدون مكتب ثابت</SelectItem>}
                  {desks.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            {!plan.includesDesk && plan.deskAddonPrice !== null && <FieldDescription>إضافة {money(plan.deskAddonPrice)}.</FieldDescription>}
          </Field>
        )}
        {contract && (
          <Field>
            <FieldLabel>عقد الاشتراك (النسخة {contract.version})</FieldLabel>
            <div tabIndex={0} className="max-h-48 overflow-y-auto whitespace-pre-line rounded-lg border bg-muted p-4 text-sm font-light">{contract.body}</div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} />
              قرأت العقد وأوافق عليه
            </label>
          </Field>
        )}
        <Button size="lg" onClick={buy} disabled={pending || !accepted || (plan.includesDesk && !deskId)}>
          {pending && <Spinner data-icon="inline-start" />}
          تأكيد الاشتراك
        </Button>
      </FieldGroup>
    </>
  );
}
