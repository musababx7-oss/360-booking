"use client";
// My cash shift: cash is only taken into an open shift, and closing it compares the counted drawer with what was recorded.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api, errorText } from "@/lib/api";
import { useFormat, useT } from "@/components/lang";
import type { Shift } from "@/lib/types";

type Ctx = { shift: Shift | null; cashTotal: number; setShift: (s: Shift | null) => void; refresh: () => void };
const ShiftContext = createContext<Ctx>({ shift: null, cashTotal: 0, setShift: () => {}, refresh: () => {} });
export const useShift = () => useContext(ShiftContext);

export function ShiftProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ shift: Shift | null; cashTotal: number }>({ shift: null, cashTotal: 0 });
  const refresh = useCallback(() => {
    api<{ shift: Shift | null; cashTotal: number }>("/shifts/current").then(setState, () => {});
  }, []);
  const setShift = useCallback((shift: Shift | null) => setState({ shift, cashTotal: 0 }), []);
  useEffect(refresh, [refresh]);

  return <ShiftContext value={{ ...state, setShift, refresh }}>{children}</ShiftContext>;
}

export function ShiftBar() {
  const t = useT();
  const { money, time } = useFormat();
  const { shift, cashTotal, setShift } = useShift();
  const [pending, setPending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [counted, setCounted] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setPending(true);
    try {
      setShift(await api<Shift>("/shifts", { method: "POST" }));
      toast.success(t("فُتحت الوردية.", "Shift opened."));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setPending(false);
    }
  }

  async function close() {
    if (!shift) return;
    setPending(true);
    setError(null);
    try {
      const r = await api<Shift>(`/shifts/${shift.id}/close`, { body: { countedCash: Number(counted) } });
      setShift(null);
      setClosing(false);
      setCounted("");
      const diff = r.difference ?? 0;
      const text = t(`أُغلقت الوردية. المتوقع ${money(r.expectedCash ?? 0)}، المعدود ${money(r.countedCash ?? 0)}.`, `Shift closed. Expected ${money(r.expectedCash ?? 0)}, counted ${money(r.countedCash ?? 0)}.`);
      if (diff === 0) toast.success(text); else toast.warning(t(`${text} الفرق ${money(diff)}.`, `${text} Difference ${money(diff)}.`));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {shift ? (
        <>
          <Badge className="bg-success text-white">{t(`الوردية مفتوحة منذ ${time(shift.openedAt)} · في الدرج ${money(cashTotal)}`, `Shift open since ${time(shift.openedAt)} · ${money(cashTotal)} in the drawer`)}</Badge>
          <Button size="sm" variant="outline" onClick={() => setClosing(true)}>{t("أغلق الوردية", "Close shift")}</Button>
        </>
      ) : (
        <>
          <Badge variant="outline">{t("لا توجد وردية مفتوحة", "No open shift")}</Badge>
          <Button size="sm" onClick={open} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}{t("افتح الوردية", "Open shift")}</Button>
        </>
      )}
      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("إغلاق الوردية", "Close shift")}</DialogTitle>
            <DialogDescription>{t("عُدّ النقد في الدرج واكتب المبلغ. يُقارن بما سُجّل في الوردية.", "Count the cash in the drawer and enter the amount. It is compared with what the shift recorded.")}</DialogDescription>
          </DialogHeader>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <Field>
            <FieldLabel htmlFor="counted">{t("النقد المعدود (د.ل)", "Counted cash (LYD)")}</FieldLabel>
            <Input id="counted" type="number" inputMode="decimal" min={0} step="0.01" dir="ltr" value={counted} onChange={(e) => setCounted(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClosing(false)}>{t("تراجع", "Cancel")}</Button>
            <Button onClick={close} disabled={pending || counted === ""}>{pending && <Spinner data-icon="inline-start" />}{t("أغلق", "Close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
