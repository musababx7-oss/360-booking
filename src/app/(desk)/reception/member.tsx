"use client";
// Finding a person and doing what the desk does for them: ID, photo, phone activation, manual check-in, printing.
import { useEffect, useState } from "react";
import { CopyIcon, LogInIcon, LogOutIcon, PrinterIcon, SearchIcon, SmartphoneIcon } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { ApiError, api, arabicError, errorText } from "@/lib/api";
import { money, time } from "@/lib/format";
import type { UserHit } from "@/lib/types";
import { MemberAccount } from "./member-account";
import { Last4, PersonPhoto } from "./person";
import { ReasonDialog } from "./reason-dialog";

export function MemberSearch({ picked, onPick }: { picked: UserHit | null; onPick: (u: UserHit | null) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<UserHit[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => api<UserHit[]>(`/reception/users?q=${encodeURIComponent(q.trim())}`).then(setHits, () => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  const shown = q.trim().length < 2 ? [] : hits;

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <Card>
        <CardHeader><CardTitle>ابحث عن شخص</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input className="ps-10" placeholder="الاسم أو البريد أو الهاتف" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث" autoFocus />
          </div>
          <div className="flex flex-col divide-y">
            {shown.map((u) => (
              <button key={u.id} type="button" onClick={() => onPick(u)}
                className="flex items-center gap-3 rounded-md px-2 py-2.5 text-start hover:bg-tint aria-pressed:bg-tint" aria-pressed={picked?.id === u.id}>
                <PersonPhoto name={u.name} photoKey={u.photoKey} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-bold">{u.name}</span>
                  <span className="truncate text-sm text-muted-foreground" dir="ltr">{u.phoneNumber ?? u.email}</span>
                </span>
              </button>
            ))}
            {q.trim().length >= 2 && shown.length === 0 && <p className="py-3 text-sm text-muted-foreground">لا نتائج.</p>}
          </div>
        </CardContent>
      </Card>
      {picked ? <MemberCard key={picked.id} user={picked} onChanged={onPick} /> : (
        <Card className="items-center justify-center p-12 text-muted-foreground">اختر شخصًا لعرض بطاقته.</Card>
      )}
    </div>
  );
}

function MemberCard({ user, onChanged }: { user: UserHit; onChanged: (u: UserHit) => void }) {
  const [nid, setNid] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [activation, setActivation] = useState<{ url: string; expiresAt: string } | null>(null);
  const [manual, setManual] = useState<"in" | "out" | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [pages, setPages] = useState("");
  const [receipt, setReceipt] = useState("");
  const [refreshKey, setRefreshKey] = useState(0); // manual check-in changes who is inside

  async function run<T>(key: string, f: () => Promise<T>) {
    setBusy(key);
    try { return await f(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  }

  const saveNid = () => run("nid", async () => {
    const r = await api<{ last4: string }>(`/reception/users/${user.id}/identity`, { method: "PUT", body: { nationalId: nid } });
    toast.success("حُفظ الرقم الوطني.");
    setNid("");
    onChanged({ ...user, nationalIdLast4: r.last4 });
  });

  async function uploadPhoto(file: File) {
    await run("photo", async () => {
      const res = await fetch(`/api/v1/reception/users/${user.id}/photo`, { method: "PUT", credentials: "include", headers: { "content-type": file.type }, body: file });
      const data = await res.json();
      if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "internal", arabicError(data?.error?.code ?? "internal"));
      toast.success("حُفظت الصورة.");
      onChanged({ ...user, photoKey: data.photoKey });
    });
  }

  const activate = () => run("activate", async () => {
    const r = await api<{ token: string; expiresAt: string }>("/reception/activations", { body: { userId: user.id } });
    setActivation({ url: `${window.location.origin}/me/pass/activate?token=${encodeURIComponent(r.token)}`, expiresAt: r.expiresAt });
  });

  const print = () => run("print", async () => {
    const n = Number(pages);
    const first = await api<{ overage: { pages: number; amount: number } | null }>("/reception/usage/print", { body: { userId: user.id, pages: n, ...(receipt ? { pay: "cash", receiptNo: Number(receipt) } : {}) } });
    toast.success(first.overage ? `سُجّلت ${n} صفحة، منها ${first.overage.pages} خارج الباقة بـ ${money(first.overage.amount)}.` : `سُجّلت ${n} صفحة.`);
    setPages("");
    setReceipt("");
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-4">
        <PersonPhoto name={user.name} photoKey={user.photoKey} size="lg" />
        <div className="flex flex-col gap-1">
          <CardTitle className="text-2xl">{user.name}</CardTitle>
          <CardDescription dir="ltr" className="text-end">{user.phoneNumber ?? "—"} · {user.email}</CardDescription>
          <div className="flex flex-wrap items-center gap-2">
            <Last4 last4={user.nationalIdLast4} />
            {user.status === "suspended" && <Badge variant="destructive">موقوف</Badge>}
            <Badge variant={user.hasActiveDevice ? "default" : "outline"}>{user.hasActiveDevice ? "هاتف مفعّل" : "لا يوجد هاتف مفعّل"}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <section className="flex flex-col gap-3">
          <h3 className="font-bold">الحساب</h3>
          <MemberAccount key={refreshKey} userId={user.id} name={user.name} />
        </section>
        <Separator />
        <section className="flex flex-col gap-3">
          <h3 className="font-bold">الهوية</h3>
          <FieldGroup className="grid gap-4 md:grid-cols-2">
            {!user.nationalIdLast4 && (
              <Field>
                <FieldLabel htmlFor="nid">الرقم الوطني (بعد التحقق من البطاقة)</FieldLabel>
                <div className="flex gap-2">
                  <Input id="nid" inputMode="numeric" dir="ltr" maxLength={12} value={nid} onChange={(e) => setNid(e.target.value.replace(/\D/g, ""))} />
                  <Button onClick={saveNid} disabled={nid.length !== 12 || busy === "nid"}>{busy === "nid" && <Spinner data-icon="inline-start" />}احفظ</Button>
                </div>
                <FieldDescription>12 رقمًا. يُحفظ مشفرًا ولا يظهر بعدها إلا آخر 4 أرقام.</FieldDescription>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="photo">صورة الهوية</FieldLabel>
              <Input id="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="user" disabled={busy === "photo"}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPhoto(f); e.target.value = ""; }} />
              <FieldDescription>تظهر عند كل دخول لتقارن الوجه بها.</FieldDescription>
            </Field>
          </FieldGroup>
        </section>
        <Separator />
        <section className="flex flex-col gap-3">
          <h3 className="font-bold">الحضور</h3>
          <div className="flex flex-wrap gap-2">
            <Button onClick={activate} disabled={busy === "activate"}>
              {busy === "activate" ? <Spinner data-icon="inline-start" /> : <SmartphoneIcon data-icon="inline-start" />}
              {user.hasActiveDevice ? "فعّل هاتفًا جديدًا" : "فعّل هاتفه"}
            </Button>
            <Button variant="outline" onClick={() => setManual("in")}><LogInIcon data-icon="inline-start" />دخول يدوي</Button>
            <Button variant="outline" onClick={() => setManual("out")}><LogOutIcon data-icon="inline-start" />خروج يدوي</Button>
            {user.hasActiveDevice && <Button variant="ghost" onClick={() => setRevoking(true)}>ألغِ الهاتف المفعّل (فقدان)</Button>}
          </div>
        </section>
        <Separator />
        <section className="flex flex-col gap-3">
          <h3 className="font-bold">الطباعة</h3>
          <div className="flex flex-wrap items-end gap-2">
            <Field className="w-32">
              <FieldLabel htmlFor="pages">عدد الصفحات</FieldLabel>
              <Input id="pages" type="number" min={1} max={1000} dir="ltr" value={pages} onChange={(e) => setPages(e.target.value)} />
            </Field>
            <Field className="w-40">
              <FieldLabel htmlFor="print-receipt">إيصال (إن دُفع نقدًا)</FieldLabel>
              <Input id="print-receipt" type="number" min={1} dir="ltr" value={receipt} onChange={(e) => setReceipt(e.target.value)} />
            </Field>
            <Button onClick={print} disabled={!(Number(pages) >= 1) || busy === "print"}>
              {busy === "print" ? <Spinner data-icon="inline-start" /> : <PrinterIcon data-icon="inline-start" />}سجّل
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">تُخصم من رصيد باقته إن وُجد، وما زاد يُحسب بسعر الصفحة الإضافية.</p>
        </section>
      </CardContent>

      <Dialog open={activation !== null} onOpenChange={(o) => !o && setActivation(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تفعيل هاتف {user.name}</DialogTitle>
            <DialogDescription>ليمسح العضو هذه الشيفرة بكاميرا هاتفه، أو أرسل له الرابط. صالح حتى {activation && time(activation.expiresAt)}.</DialogDescription>
          </DialogHeader>
          {activation && (
            <div className="flex flex-col items-center gap-4">
              <div className="rounded-lg bg-white p-3 ring-6 ring-brand">
                <QRCodeSVG value={activation.url} size={224} marginSize={2} fgColor="#231F20" title="رابط التفعيل" />
              </div>
              <Button variant="outline" onClick={() => navigator.clipboard.writeText(activation.url).then(() => toast.success("نُسخ الرابط."))}>
                <CopyIcon data-icon="inline-start" />انسخ الرابط
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ReasonDialog open={manual !== null} onOpenChange={(o) => !o && setManual(null)}
        title={manual === "in" ? `تسجيل دخول ${user.name} يدويًا` : `تسجيل خروج ${user.name} يدويًا`}
        description="يُسجّل باسمك في سجل التدقيق. استعمله حين يتعذر المسح." confirm="سجّل"
        onConfirm={async (reason) => {
          await api("/reception/checkins", { body: { clientEventId: crypto.randomUUID(), userId: user.id, direction: manual, reason } });
          toast.success(manual === "in" ? "سُجّل الدخول." : "سُجّل الخروج.");
          setRefreshKey((k) => k + 1);
        }} />

      <ReasonDialog open={revoking} onOpenChange={setRevoking} title="إلغاء الهاتف المفعّل"
        description="لن يعمل الهاتف الحالي للحضور. فعّل هاتفًا جديدًا بعدها." confirm="ألغِ التفعيل"
        onConfirm={async (reason) => {
          await api(`/reception/users/${user.id}/attendance-device/revoke`, { body: { reason } });
          toast.success("أُلغي تفعيل الهاتف.");
          onChanged({ ...user, hasActiveDevice: false });
        }} />
    </Card>
  );
}
