"use client";
// Taking cash at the desk for a cash booking or an unpaid plan: the exact amount due and the paper receipt number.
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ApiError, api, errorText } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import { useShift } from "./shift";

type Target = { bookingId: string } | { subscriptionId: string };

export function CashDialog({ open, onOpenChange, target, label, amountDue, onPaid }: {
  open: boolean; onOpenChange: (o: boolean) => void; target: Target; label: string; amountDue?: number; onPaid: () => void;
}) {
  const t = useT();
  const { money } = useFormat();
  const { shift, refresh } = useShift();
  const [amount, setAmount] = useState(amountDue !== undefined ? String(amountDue) : "");
  const [receipt, setReceipt] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function take() {
    setPending(true);
    setError(null);
    try {
      await api("/payments/cash", { body: { ...target, amount: Number(amount), receiptNo: Number(receipt) } });
      toast.success(t(`استُلم ${money(Number(amount))}.`, `Received ${money(Number(amount))}.`));
      onOpenChange(false);
      refresh();
      onPaid();
    } catch (e) {
      // The server says what is due; put it in the field so the desk can check it with the member.
      const due = e instanceof ApiError ? (e.details as { due?: number } | undefined)?.due : undefined;
      if (due !== undefined) { setAmount(String(due)); setError(t(`المستحق ${money(due)}. راجع المبلغ ثم أكّد.`, `${money(due)} is due. Check the amount, then confirm.`)); }
      else setError(errorText(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("استلام نقد", "Take cash")}</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        {!shift && <Alert><AlertDescription>{t("افتح ورديتك أولًا من أعلى الصفحة.", "Open your shift first, at the top of the page.")}</AlertDescription></Alert>}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="cash-amount">{t("المبلغ (د.ل)", "Amount (LYD)")}</FieldLabel>
            <Input id="cash-amount" type="number" inputMode="decimal" min={0} step="0.01" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="cash-receipt">{t("رقم الإيصال", "Receipt number")}</FieldLabel>
            <Input id="cash-receipt" type="number" inputMode="numeric" min={1} dir="ltr" value={receipt} onChange={(e) => setReceipt(e.target.value)} />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("تراجع", "Cancel")}</Button>
          <Button onClick={take} disabled={pending || !shift || !(Number(amount) > 0) || !(Number(receipt) > 0)}>
            {pending && <Spinner data-icon="inline-start" />}
            {t("استلمت المبلغ", "Cash received")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
