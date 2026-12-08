"use client";
// DPay sends the member back here; the payment settles by webhook, so we ask until it is no longer pending.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleCheckIcon, CircleXIcon } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api, errorText } from "@/lib/api";
import { money } from "@/lib/format";
import type { PaymentView } from "@/lib/types";

const TRIES = 20;

export function PayReturn() {
  const id = useSearchParams().get("payment");
  const [p, setP] = useState<PaymentView | null>(null);
  const [error, setError] = useState<string | null>(id ? null : "رابط الدفع ناقص.");
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!id) return;
    let n = 0;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const r = await api<PaymentView>(`/payments/${id}`);
        setP(r);
        if (r.status !== "pending") return;
      } catch (e) {
        return setError(errorText(e));
      }
      if (++n < TRIES) timer = setTimeout(ask, 3000);
      else setGaveUp(true);
    };
    void ask();
    return () => clearTimeout(timer);
  }, [id]);

  const back = <Button nativeButton={false} render={<Link href="/me" />}>إلى حسابي</Button>;

  if (error) return <AuthCard title="تعذّر عرض الدفع" description={error}>{back}</AuthCard>;
  if (p?.status === "paid") {
    return (
      <AuthCard title="تم الدفع" description={`استلمنا ${money(p.amount)}. ${p.bookingId ? "حجزك مؤكد." : "اشتراكك مفعّل."}`}>
        <CircleCheckIcon className="mx-auto size-16 text-success" aria-hidden />
        {back}
      </AuthCard>
    );
  }
  if (p && p.status !== "pending") {
    return (
      <AuthCard title="لم يكتمل الدفع" description="لم يُخصم منك شيء. يمكنك المحاولة مرة أخرى من حسابك قبل انتهاء المهلة.">
        <CircleXIcon className="mx-auto size-16 text-destructive" aria-hidden />
        {back}
      </AuthCard>
    );
  }
  return (
    <AuthCard title="نتحقق من الدفع…" description={gaveUp ? "يتأخر التأكيد أحيانًا. ستجد الحالة محدثة في حسابك خلال دقائق." : "لا تغلق الصفحة."}>
      {gaveUp ? back : <Spinner className="mx-auto size-10 text-primary" />}
    </AuthCard>
  );
}
