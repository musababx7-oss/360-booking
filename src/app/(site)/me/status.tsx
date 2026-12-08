import { Badge } from "@/components/ui/badge";
import type { Booking, Subscription } from "@/lib/types";

const SUB: Record<Subscription["status"], [string, "default" | "secondary" | "destructive" | "outline"]> = {
  active: ["فعّال", "default"], pending_payment: ["بانتظار الدفع", "secondary"], frozen: ["مجمّد", "outline"],
  expired: ["منتهٍ", "outline"], cancelled: ["ملغى", "destructive"],
};
const BOOK: Record<Booking["status"], [string, "default" | "secondary" | "destructive" | "outline"]> = {
  confirmed: ["مؤكد", "default"], pending_payment: ["بانتظار الدفع", "secondary"], checked_in: ["حاضر", "default"],
  completed: ["مكتمل", "outline"], released: ["أُفرج عنه", "outline"], cancelled: ["ملغى", "destructive"],
};

export const SubStatus = ({ s }: { s: Subscription["status"] }) => <Badge variant={SUB[s][1]}>{SUB[s][0]}</Badge>;
export const BookingStatus = ({ s }: { s: Booking["status"] }) => <Badge variant={BOOK[s][1]}>{BOOK[s][0]}</Badge>;
