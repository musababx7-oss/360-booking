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
import { useFormat, useT } from "@/components/lang";
import type { PaymentView } from "@/lib/types";

const TRIES = 20;

export function PayReturn() {
  const id = useSearchParams().get("payment");
  const t = useT();
  const { money } = useFormat();
  const [p, setP] = useState<PaymentView | null>(null);
  const [error, setError] = useState<string | null>(id ? null : t("رابط الدفع ناقص.", "The payment link is incomplete."));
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

  const back = <Button nativeButton={false} render={<Link href="/me" />}>{t("إلى حسابي", "Go to my account")}</Button>;

  if (error) return <AuthCard title={t("تعذّر عرض الدفع", "Couldn't show the payment")} description={error}>{back}</AuthCard>;
  if (p?.status === "paid") {
    return (
      <AuthCard title={t("تم الدفع", "Payment received")}
        description={t(
          `استلمنا ${money(p.amount)}. ${p.bookingId ? "حجزك مؤكد." : "اشتراكك مفعّل."}`,
          `We received ${money(p.amount)}. ${p.bookingId ? "Your booking is confirmed." : "Your subscription is active."}`,
        )}>
        <CircleCheckIcon className="mx-auto size-16 text-success" aria-hidden />
        {back}
      </AuthCard>
    );
  }
  if (p && p.status !== "pending") {
    return (
      <AuthCard title={t("لم يكتمل الدفع", "Payment not completed")} description={t("لم يُخصم منك شيء. يمكنك المحاولة مرة أخرى من حسابك قبل انتهاء المهلة.", "Nothing was charged. You can try again from your account before the deadline.")}>
        <CircleXIcon className="mx-auto size-16 text-destructive" aria-hidden />
        {back}
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("نتحقق من الدفع…", "Checking your payment…")}
      description={gaveUp
        ? t("يتأخر التأكيد أحيانًا. ستجد الحالة محدثة في حسابك خلال دقائق.", "Confirmation is sometimes slow. Your account will show the updated status within a few minutes.")
        : t("لا تغلق الصفحة.", "Don't close this page.")}>
      {gaveUp ? back : <Spinner className="mx-auto size-10 text-primary" />}
    </AuthCard>
  );
}
