"use client";
// Paying for a booking or a plan: online through DPay, from account credit, or in cash at reception.
import { useEffect, useState } from "react";
import { CreditCardIcon, WalletIcon, BanknoteIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, errorText } from "@/lib/api";
import { money, time } from "@/lib/format";
import type { Checkout, CreditStatement } from "@/lib/types";

type Target = { bookingId: string } | { subscriptionId: string };

export function PayPanel({ target, amount, payBy, cashAllowed = true, onPaid }: {
  target: Target; amount: number; payBy?: string | null; cashAllowed?: boolean; onPaid: () => void;
}) {
  const [credit, setCredit] = useState<number | null>(null);
  const [pending, setPending] = useState<"dpay" | "credit" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<CreditStatement>("/me/credit").then((c) => setCredit(c.balance), () => setCredit(0));
  }, []);

  async function online() {
    setPending("dpay");
    setError(null);
    try {
      const c = await api<Checkout>("/payments/dpay/checkout", { body: target });
      window.location.assign(c.checkoutUrl); // DPay brings the member back to /pay/return
    } catch (e) {
      setError(errorText(e));
      setPending(null);
    }
  }

  async function fromCredit() {
    setPending("credit");
    setError(null);
    try {
      await api("/payments/credit", { body: target });
      toast.success("تم الدفع من رصيدك.");
      onPaid();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg">المبلغ المستحق: <b>{money(amount)}</b></p>
      {payBy && <p className="text-sm text-muted-foreground">ادفع قبل الساعة {time(payBy)}، وإلا يُلغى الحجز تلقائيًا.</p>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <Button size="lg" onClick={online} disabled={!!pending}>
        {pending === "dpay" ? <Spinner data-icon="inline-start" /> : <CreditCardIcon data-icon="inline-start" />}
        ادفع إلكترونيًا
      </Button>
      {credit !== null && credit >= amount && (
        <Button size="lg" variant="outline" onClick={fromCredit} disabled={!!pending}>
          {pending === "credit" ? <Spinner data-icon="inline-start" /> : <WalletIcon data-icon="inline-start" />}
          ادفع من رصيدك ({money(credit)})
        </Button>
      )}
      {cashAllowed && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <BanknoteIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          أو ادفع نقدًا في الاستقبال قبل انتهاء المهلة.
        </p>
      )}
    </div>
  );
}
