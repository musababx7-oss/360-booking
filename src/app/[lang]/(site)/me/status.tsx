"use client";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/components/lang";
import type { Booking, Subscription } from "@/lib/types";

type Variant = "default" | "secondary" | "destructive" | "outline";
type Label = { ar: string; en: string; variant: Variant };

const SUB: Record<Subscription["status"], Label> = {
  active: { ar: "فعّال", en: "Active", variant: "default" },
  pending_payment: { ar: "بانتظار الدفع", en: "Awaiting payment", variant: "secondary" },
  frozen: { ar: "مجمّد", en: "Frozen", variant: "outline" },
  expired: { ar: "منتهٍ", en: "Expired", variant: "outline" },
  cancelled: { ar: "ملغى", en: "Cancelled", variant: "destructive" },
};
const BOOK: Record<Booking["status"], Label> = {
  confirmed: { ar: "مؤكد", en: "Confirmed", variant: "default" },
  pending_payment: { ar: "بانتظار الدفع", en: "Awaiting payment", variant: "secondary" },
  checked_in: { ar: "حاضر", en: "Checked in", variant: "default" },
  completed: { ar: "مكتمل", en: "Completed", variant: "outline" },
  released: { ar: "أُفرج عنه", en: "Released", variant: "outline" },
  cancelled: { ar: "ملغى", en: "Cancelled", variant: "destructive" },
};

function StatusBadge({ l }: { l: Label }) {
  const t = useT();
  return <Badge variant={l.variant}>{t(l.ar, l.en)}</Badge>;
}

export const SubStatus = ({ s }: { s: Subscription["status"] }) => <StatusBadge l={SUB[s]} />;
export const BookingStatus = ({ s }: { s: Booking["status"] }) => <StatusBadge l={BOOK[s]} />;
