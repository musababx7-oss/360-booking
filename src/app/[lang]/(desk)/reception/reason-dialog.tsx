"use client";
// A staff action that must say why (it is written to the audit log).
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "@/components/lang";
import { errorText } from "@/lib/api";

export function ReasonDialog({ open, onOpenChange, title, description, label, confirm, onConfirm }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; label?: string; confirm: string;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      setReason("");
      onOpenChange(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <Field>
          <FieldLabel htmlFor="reason">{label ?? t("السبب", "Reason")}</FieldLabel>
          <Input id="reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("تراجع", "Cancel")}</Button>
          <Button onClick={go} disabled={pending || !reason.trim()}>{pending && <Spinner data-icon="inline-start" />}{confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
