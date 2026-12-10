"use client";
// Reception accounts: the manager creates them, sets a new password when one is forgotten, and switches them off or on.
import { useState } from "react";
import { KeyRoundIcon, PowerIcon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "@/components/lang";
import { useLoad } from "@/components/use-load";
import { api, errorText } from "@/lib/api";
import { AdminTitle } from "../admin-shell";
import { fullError } from "../form-bits";

type Account = { id: string; name: string; email: string; status: "active" | "suspended" };

export function StaffAdmin() {
  const t = useT();
  const { data, reload } = useLoad<Account[]>("/admin/staff");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState<Account | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await api("/admin/staff", { body: form });
      toast.success(t("أُنشئ حساب الاستقبال. أعطِ الموظف بريده وكلمة المرور.", "The reception account was created. Give the person their email and password."));
      setForm({ name: "", email: "", password: "" });
      reload();
    } catch (err) {
      setError(fullError(err));
    } finally {
      setCreating(false);
    }
  }

  async function setPassword() {
    if (!resetting) return;
    setBusy(true);
    try {
      await api(`/admin/staff/${resetting.id}/password`, { body: { password: newPassword } });
      toast.success(t("غُيّرت كلمة المرور وخرج الموظف من كل الأجهزة.", "The password was changed and the person was signed out everywhere."));
      setResetting(null);
      setNewPassword("");
    } catch (err) {
      toast.error(fullError(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(a: Account) {
    try {
      await api(`/admin/staff/${a.id}`, { method: "PATCH", body: { active: a.status !== "active" } });
      toast.success(a.status === "active" ? t("أُوقف الحساب.", "The account was switched off.") : t("أُعيد تفعيل الحساب.", "The account was switched back on."));
      reload();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  return (
    <>
      <AdminTitle title={t("موظفو الاستقبال", "Reception staff")}
        description={t("أنت من ينشئ حسابات الاستقبال. إن نسي الموظف كلمة المرور فاضبط له واحدة جديدة، أو يستعيدها بنفسه برمز على بريده.", "You create the reception accounts. If someone forgets their password, set a new one, or they can reset it themselves with a code sent to their email.")} />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader><CardTitle>{t("الحسابات", "Accounts")}</CardTitle></CardHeader>
          <CardContent className="flex flex-col divide-y">
            {!data ? <Skeleton className="h-24" /> : data.length === 0 ? <p className="py-3 text-muted-foreground">{t("لا يوجد موظف استقبال بعد.", "No reception staff yet.")}</p> : data.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2 font-bold">{a.name}{a.status === "suspended" && <Badge variant="secondary">{t("موقوف", "Off")}</Badge>}</span>
                  <span className="truncate text-sm text-muted-foreground" dir="ltr">{a.email}</span>
                </div>
                <Button variant="outline" size="sm" onClick={() => { setResetting(a); setNewPassword(""); }}><KeyRoundIcon data-icon="inline-start" />{t("كلمة مرور جديدة", "New password")}</Button>
                <Button variant="ghost" size="sm" onClick={() => toggle(a)}><PowerIcon data-icon="inline-start" />{a.status === "active" ? t("إيقاف", "Switch off") : t("تفعيل", "Switch on")}</Button>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("حساب جديد", "New account")}</CardTitle>
            <CardDescription>{t("البريد يُعتبر مؤكَّدًا، ويدخل الموظف به مباشرة.", "The email counts as confirmed; the person can log in with it right away.")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={create}>
              <FieldGroup>
                {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
                <Field>
                  <FieldLabel htmlFor="s-name">{t("الاسم", "Name")}</FieldLabel>
                  <Input id="s-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" required minLength={2} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="s-email">{t("البريد الإلكتروني", "Email")}</FieldLabel>
                  <Input id="s-email" type="email" dir="ltr" autoCapitalize="none" spellCheck={false} autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="s-pass">{t("كلمة المرور الأولى", "First password")}</FieldLabel>
                  <Input id="s-pass" type="password" dir="ltr" autoComplete="new-password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
                  <FieldDescription>{t("8 أحرف على الأقل. يغيّرها الموظف لاحقًا من «نسيت كلمة المرور».", "At least 8 characters. The person can change it later from “Forgot your password?”.")}</FieldDescription>
                </Field>
                <Button type="submit" disabled={creating}>{creating ? <Spinner data-icon="inline-start" /> : <UserPlusIcon data-icon="inline-start" />}{t("أنشئ الحساب", "Create account")}</Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
      <Dialog open={!!resetting} onOpenChange={(o) => !o && setResetting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(`كلمة مرور جديدة لـ ${resetting?.name ?? ""}`, `New password for ${resetting?.name ?? ""}`)}</DialogTitle>
            <DialogDescription>{t("سيخرج الموظف من كل الأجهزة ويدخل بالكلمة الجديدة.", "The person is signed out everywhere and logs in with the new password.")}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="r-pass">{t("كلمة المرور الجديدة", "New password")}</FieldLabel>
            <Input id="r-pass" type="password" dir="ltr" autoComplete="new-password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button onClick={setPassword} disabled={busy || newPassword.length < 8}>{busy && <Spinner data-icon="inline-start" />}{t("احفظ", "Save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
