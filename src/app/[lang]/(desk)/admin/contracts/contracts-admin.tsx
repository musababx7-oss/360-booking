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
import { useFormat, useT } from "@/components/lang";
import type { Contract } from "@/lib/types";
import { AdminTitle } from "../admin-shell";
import { useToday } from "@/components/use-today";
import { fullError } from "../form-bits";

type Version = { id: string; version: number; effectiveFrom: string; createdAt: string; acceptedCount: number };

export function ContractsAdmin() {
  const versions = useLoad<Version[]>("/admin/contracts");
  const t = useT();
  const { dateLong } = useFormat();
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
      toast.success(t("نُشرت نسخة جديدة من العقد.", "A new contract version was published."));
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
      <AdminTitle title={t("العقد", "Contract")} description={t("يوافق عليه المشترك عند الشراء. النسخ السابقة محفوظة كما وافق عليها أصحابها.", "Members accept it when they buy. Earlier versions are kept exactly as their members accepted them.")} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>{t("نسخة جديدة", "New version")}</CardTitle>
            <CardDescription>{t("ابدأ من النص الحالي وعدّله. لا يُغيّر ما وافق عليه المشتركون سابقًا.", "Start from the current text and edit it. What members already accepted does not change.")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <Field>
              <FieldLabel htmlFor="c-body">{t("نص العقد", "Contract text")}</FieldLabel>
              <Textarea id="c-body" className="min-h-80 leading-relaxed" value={text} onChange={(e) => setBody(e.target.value)} />
            </Field>
            <Field className="w-48">
              <FieldLabel htmlFor="c-from">{t("يسري من", "Effective from")}</FieldLabel>
              <Input id="c-from" type="date" dir="ltr" min={today ?? undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
              <FieldDescription>{t("من يشتري قبلها يوافق على النسخة الحالية.", "Anyone who buys before then accepts the current version.")}</FieldDescription>
            </Field>
            <Button className="self-start" onClick={publish} disabled={pending || !text.trim() || body === null}>{pending && <Spinner data-icon="inline-start" />}{t("انشر النسخة", "Publish version")}</Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("النسخ", "Versions")}</CardTitle></CardHeader>
          <CardContent className="flex flex-col divide-y">
            {!versions.data ? <Skeleton className="h-24" /> : versions.data.length === 0 ? <p className="text-sm text-muted-foreground">{t("لا توجد نسخة بعد.", "No versions yet.")}</p>
              : [...versions.data].sort((a, b) => b.version - a.version).map((v) => (
                <div key={v.id} className="flex flex-col gap-1 py-3">
                  <span className="flex items-center gap-2 font-bold">{t(`النسخة ${v.version}`, `Version ${v.version}`)}
                    {current.data?.id === v.id && <Badge>{t("سارية", "In effect")}</Badge>}
                    {v.effectiveFrom > (today ?? "") && <Badge variant="secondary">{t("قادمة", "Upcoming")}</Badge>}
                  </span>
                  <span className="text-sm text-muted-foreground">{t(`من ${dateLong(`${v.effectiveFrom}T12:00:00Z`)} · وافق عليها ${v.acceptedCount}`, `From ${dateLong(`${v.effectiveFrom}T12:00:00Z`)} · accepted by ${v.acceptedCount}`)}</span>
                </div>
              ))}
            {current.data && <Button variant="ghost" size="sm" className="mt-2 self-start" onClick={() => setViewing(true)}><EyeIcon data-icon="inline-start" />{t("اعرض النص الساري", "View the text in effect")}</Button>}
          </CardContent>
        </Card>
      </div>
      <Dialog open={viewing} onOpenChange={setViewing}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{t(`النسخة ${current.data?.version ?? ""}`, `Version ${current.data?.version ?? ""}`)}</DialogTitle></DialogHeader>
          <p className="whitespace-pre-wrap leading-relaxed">{current.data?.body}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
