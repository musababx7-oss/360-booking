"use client";
// The subscription contract: every version is kept; a new one applies to subscriptions from its date on.
import { useState } from "react";
import { EyeIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useLoad } from "@/components/use-load";
import { api } from "@/lib/api";
import { dateLong } from "@/lib/format";
import type { Contract } from "@/lib/types";
import { AdminTitle } from "../admin-shell";
import { useToday } from "@/components/use-today";
import { fullError } from "../form-bits";

type Version = { id: string; version: number; effectiveFrom: string; createdAt: string; acceptedCount: number };

export function ContractsAdmin() {
  const versions = useLoad<Version[]>("/admin/contracts");
  const current = useLoad<Contract>("/contracts/current");
  const [body, setBody] = useState<string | null>(null);
  // The date starts as today in the browser; while the page is prerendered there is no date yet.
  const today = useToday();
  const [pickedFrom, setFrom] = useState<string | null>(null);
  const from = pickedFrom ?? today ?? "";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  const text = body ?? current.data?.body ?? "";

  async function publish() {
    setPending(true);
    setError(null);
    try {
      await api("/admin/contracts", { body: { body: text, effectiveFrom: from } });
      toast.success("نُشرت نسخة جديدة من العقد.");
      setBody(null);
      versions.reload();
      current.reload();
    } catch (e) {
      setError(fullError(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <AdminTitle title="العقد" description="يوافق عليه المشترك عند الشراء. النسخ السابقة محفوظة كما وافق عليها أصحابها." />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>نسخة جديدة</CardTitle>
            <CardDescription>ابدأ من النص الحالي وعدّله. لا يُغيّر ما وافق عليه المشتركون سابقًا.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <Field>
              <FieldLabel htmlFor="c-body">نص العقد</FieldLabel>
              <Textarea id="c-body" className="min-h-80 leading-relaxed" value={text} onChange={(e) => setBody(e.target.value)} />
            </Field>
            <Field className="w-48">
              <FieldLabel htmlFor="c-from">يسري من</FieldLabel>
              <Input id="c-from" type="date" dir="ltr" min={today ?? undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
              <FieldDescription>من يشتري قبلها يوافق على النسخة الحالية.</FieldDescription>
            </Field>
            <Button className="self-start" onClick={publish} disabled={pending || !text.trim() || body === null}>{pending && <Spinner data-icon="inline-start" />}انشر النسخة</Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>النسخ</CardTitle></CardHeader>
          <CardContent className="flex flex-col divide-y">
            {!versions.data ? <Skeleton className="h-24" /> : versions.data.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد نسخة بعد.</p>
              : [...versions.data].sort((a, b) => b.version - a.version).map((v) => (
                <div key={v.id} className="flex flex-col gap-1 py-3">
                  <span className="flex items-center gap-2 font-bold">النسخة {v.version}
                    {current.data?.id === v.id && <Badge>سارية</Badge>}
                    {v.effectiveFrom > (today ?? "") && <Badge variant="secondary">قادمة</Badge>}
                  </span>
                  <span className="text-sm text-muted-foreground">من {dateLong(`${v.effectiveFrom}T12:00:00Z`)} · وافق عليها {v.acceptedCount}</span>
                </div>
              ))}
            {current.data && <Button variant="ghost" size="sm" className="mt-2 self-start" onClick={() => setViewing(true)}><EyeIcon data-icon="inline-start" />اعرض النص الساري</Button>}
          </CardContent>
        </Card>
      </div>
      <Dialog open={viewing} onOpenChange={setViewing}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>النسخة {current.data?.version}</DialogTitle></DialogHeader>
          <p className="whitespace-pre-wrap leading-relaxed">{current.data?.body}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
