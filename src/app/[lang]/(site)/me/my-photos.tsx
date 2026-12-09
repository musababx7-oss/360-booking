"use client";
// The member's face photo for reception. Sent once and kept as is: it cannot be changed or removed, only added to,
// and the member never sees it again (the user's rule). Reception compares it with the face at the door.
import { useState } from "react";
import { CameraIcon, ImagePlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useLoad } from "@/components/use-load";
import { ApiError, arabicError, errorText } from "@/lib/api";
import { useT } from "@/components/lang";

type Count = { count: number; max: number };

export function MyPhotos() {
  const t = useT();
  const { data, reload } = useLoad<Count>("/me/photos/count");
  // The chosen file and a local preview of it, shown only before sending.
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const file = picked?.file ?? null;
  const preview = picked?.url ?? null;
  const pick = (f: File | null) => setPicked((old) => {
    if (old) URL.revokeObjectURL(old.url);
    return f ? { file: f, url: URL.createObjectURL(f) } : null;
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!file) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/me/photos", { method: "POST", credentials: "include", headers: { "content-type": file.type }, body: file });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(res.status, body?.error?.code ?? "internal", arabicError(body?.error?.code ?? "internal"));
      toast.success(t("وصلت صورتك إلى الاستقبال.", "Your photo reached reception."));
      pick(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }

  if (!data) return null;
  const none = data.count === 0;
  const full = data.count >= data.max;

  return (
    <Card className={none ? "ring-2 ring-primary" : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CameraIcon className="size-5 text-primary" aria-hidden />{t("صورتك عند الدخول", "Your photo for entry")}</CardTitle>
        <CardDescription>
          {none
            ? t("أرسل صورة واضحة لوجهك. يراها الاستقبال فقط ليتأكد أن صاحب البطاقة هو من يدخل. لا نطلب هوية ولا رقمًا وطنيًا.",
              "Send a clear photo of your face. Only reception sees it, to check that the pass holder is the one coming in. We don't ask for ID or a national number.")
            : t(`أرسلت ${data.count === 1 ? "صورة واحدة" : `${data.count} صور`}. يراها الاستقبال فقط.`,
              `You sent ${data.count === 1 ? "one photo" : `${data.count} photos`}. Only reception sees them.`)}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {none && <p className="text-sm">{t("تحتاجها قبل تفعيل هاتفك لبطاقة الدخول.", "You need it before you can activate your phone for the entry pass.")}</p>}
        {!full && (
          <Button variant={none ? "default" : "outline"} className="self-start" nativeButton={false}
            render={<label htmlFor="my-photo" className="cursor-pointer" />}>
            <ImagePlusIcon data-icon="inline-start" />{none ? t("التقط صورتك", "Take your photo") : t("أضف صورة أخرى", "Add another photo")}
          </Button>
        )}
        <input id="my-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="user" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) { setError(null); pick(f); } e.target.value = ""; }} />
        {full && <p className="text-sm text-muted-foreground">{t(`وصلت إلى الحد الأقصى (${data.max} صور).`, `You reached the limit (${data.max} photos).`)}</p>}
      </CardContent>

      <Dialog open={file !== null} onOpenChange={(o) => !o && pick(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("أرسل هذه الصورة؟", "Send this photo?")}</DialogTitle>
            <DialogDescription>{t("بعد الإرسال لا يمكن تغييرها أو حذفها ولن تظهر لك، لكن يمكنك إضافة صورة أخرى لاحقًا.", "Once sent, it can't be changed or deleted and you won't see it again, but you can add another photo later.")}</DialogDescription>
          </DialogHeader>
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview of a file the member picked, before sending */}
          {preview && <img src={preview} alt={t("الصورة المختارة", "The chosen photo")} className="mx-auto max-h-72 rounded-lg object-contain" />}
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter>
            <Button variant="outline" onClick={() => pick(null)}>{t("اختر غيرها", "Choose another")}</Button>
            <Button onClick={send} disabled={pending}>{pending && <Spinner data-icon="inline-start" />}{t("أرسل", "Send")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
