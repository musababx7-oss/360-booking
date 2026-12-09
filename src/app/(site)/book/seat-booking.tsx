"use client";
// A seat for a whole day from one of my subscriptions; the platform picks the seat.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { dateShort, localDay, time } from "@/lib/format";
import type { Availability, Subscription } from "@/lib/types";
import { useToday } from "@/components/use-today";
import { BookingError } from "./booking-error";

export function SeatBooking() {
  const router = useRouter();
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  // The date starts as today in the browser; while the page is prerendered there is no date yet.
  const today = useToday();
  const [pickedDate, setDate] = useState<string | null>(null);
  const date = pickedDate ?? today ?? "";
  const [subId, setSubId] = useState("");
  // The day the answer is for, so a stale answer is never shown for a new day.
  const [day, setDay] = useState<{ date: string; avail: Availability | null } | null>(null);
  const avail = day?.date === date ? day.avail : null;
  const closed = day?.date === date && day.avail === null;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    api<Subscription[]>("/me/subscriptions").then((s) => setSubs(s.filter((x) => x.status === "active" || x.status === "pending_payment")), () => setSubs([]));
  }, []);

  // Only the subscriptions that cover the chosen day.
  const usable = useMemo(() => (subs ?? []).filter((s) => localDay(new Date(s.startsAt)) <= date && date < localDay(new Date(s.endsAt))), [subs, date]);
  const chosenSub = usable.some((s) => s.id === subId) ? subId : usable[0]?.id ?? "";

  useEffect(() => {
    if (!date) return;
    api<Availability>(`/availability?date=${date}&kind=seat`).then((a) => setDay({ date, avail: a }), () => setDay({ date, avail: null }));
  }, [date]);

  async function book() {
    setPending(true);
    setError(null);
    try {
      await api("/bookings", { body: { kind: "seat", date, subscriptionId: chosenSub } });
      toast.success(`حُجز مقعدك ليوم ${dateShort(`${date}T12:00:00Z`)}.`);
      router.push("/me");
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  }

  if (subs && subs.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>لا يوجد لديك اشتراك</EmptyTitle>
          <EmptyDescription>المقعد يأتي مع خطة يومية أو شهرية.</EmptyDescription>
        </EmptyHeader>
        <Button nativeButton={false} render={<Link href="/plans" />}>اختر خطة</Button>
      </Empty>
    );
  }

  return (
    <FieldGroup>
      {error !== null && <BookingError error={error} />}
      <Field>
        <FieldLabel htmlFor="seat-date">اليوم</FieldLabel>
        <Input id="seat-date" type="date" min={today ?? undefined} value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" />
        <FieldDescription>
          {closed ? "المساحة مغلقة في هذا اليوم."
            : avail ? `من ${time(avail.opensAt)} إلى ${time(avail.closesAt)} · ${avail.seats?.free ?? 0} مقعد متاح من ${avail.seats?.total ?? 0}`
            : "…"}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>من اشتراك</FieldLabel>
        <Select value={chosenSub} onValueChange={(v) => setSubId(v ?? "")}>
          <SelectTrigger className="w-full"><SelectValue placeholder="لا يوجد اشتراك يغطي هذا اليوم" /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {usable.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.planName}{s.status === "pending_payment" ? " (غير مدفوع)" : ""}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <Button size="lg" onClick={book} disabled={pending || !chosenSub || closed || avail?.seats?.free === 0}>
        {pending && <Spinner data-icon="inline-start" />}
        احجز المقعد
      </Button>
    </FieldGroup>
  );
}
