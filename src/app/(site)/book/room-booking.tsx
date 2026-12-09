"use client";
// A meeting room by the hour: pick a day, a room, a free start time and a length, then how to pay.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PayPanel } from "@/components/pay-panel";
import { api } from "@/lib/api";
import { localDay, money, time } from "@/lib/format";
import type { Availability, Booking, Space, Subscription } from "@/lib/types";
import { useToday } from "@/components/use-today";
import { BookingError } from "./booking-error";

type Balance = { roomMinutes: { left: number } };
type Room = NonNullable<Availability["rooms"]>[number];
const MIN = 60_000;

/** Start times on the room's grid that fit `minutes` before closing without touching a busy interval or the past. */
function freeStarts(av: Availability, room: Room, minutes: number) {
  const open = new Date(av.opensAt).getTime();
  const close = new Date(av.closesAt).getTime();
  const busy = room.busy.map((b) => [new Date(b.startsAt).getTime(), new Date(b.endsAt).getTime()]);
  const out: string[] = [];
  for (let t = open; t + minutes * MIN <= close; t += room.slotMinutes * MIN) {
    const end = t + minutes * MIN;
    if (t > Date.now() && !busy.some(([a, b]) => t < b && a < end)) out.push(new Date(t).toISOString());
  }
  return out;
}

const durationText = (m: number) => (m % 60 === 0 ? `${m / 60} ساعة` : `${m} دقيقة`);

export function RoomBooking() {
  const router = useRouter();
  // The date starts as today in the browser; while the page is prerendered there is no date yet.
  const today = useToday();
  const [pickedDate, setDate] = useState<string | null>(null);
  const date = pickedDate ?? today ?? "";
  const [day, setDay] = useState<{ date: string; avail: Availability | null } | null>(null);
  const avail = day?.date === date ? day.avail : null;
  const closed = day?.date === date && day.avail === null;
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [roomId, setRoomId] = useState("");
  const [wantMinutes, setMinutes] = useState(60);
  const [wantStart, setStart] = useState("");
  const [attendees, setAttendees] = useState(2);
  const [wantMethod, setMethod] = useState<"included" | "online" | "cash">("online");
  const [balance, setBalance] = useState<{ subId: string; left: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [toPay, setToPay] = useState<Booking | null>(null);

  useEffect(() => {
    api<Space[]>("/spaces").then((s) => setSpaces(s.filter((x) => x.kind === "room")), () => {});
    api<Subscription[]>("/me/subscriptions").then((s) => setSubs(s.filter((x) => x.status === "active")), () => {});
  }, []);

  useEffect(() => {
    if (!date) return;
    api<Availability>(`/availability?date=${date}&kind=room`).then((a) => setDay({ date, avail: a }), () => setDay({ date, avail: null }));
  }, [date]);

  const rooms = avail?.rooms ?? [];
  const room = rooms.find((r) => r.spaceId === roomId) ?? rooms[0];
  const rules = spaces.find((s) => s.id === room?.spaceId);
  const lengths = useMemo(() => {
    if (!room) return [];
    const step = room.slotMinutes;
    const lo = rules?.minMinutes ?? step;
    const hi = rules?.maxMinutes ?? step * 4;
    const out: number[] = [];
    for (let m = lo; m <= hi; m += step) out.push(m);
    return out;
  }, [room, rules]);
  const minutes = lengths.includes(wantMinutes) ? wantMinutes : lengths[0] ?? wantMinutes;

  const starts = useMemo(() => (avail && room ? freeStarts(avail, room, minutes) : []), [avail, room, minutes]);
  const start = starts.includes(wantStart) ? wantStart : starts[0] ?? "";

  // An active subscription covering this day may pay with its included room minutes.
  const sub = subs.find((s) => localDay(new Date(s.startsAt)) <= date && date < localDay(new Date(s.endsAt)) && s.roomMinutesQuota > 0);
  const subId = sub?.id;
  useEffect(() => {
    if (subId) api<Balance>(`/subscriptions/${subId}/balance`).then((b) => setBalance({ subId, left: b.roomMinutes.left }), () => setBalance({ subId, left: 0 }));
  }, [subId]);
  const left = balance && balance.subId === subId ? balance.left : null;
  const canInclude = sub !== undefined && left !== null && left >= minutes;
  const method = wantMethod === "included" && !canInclude ? "online" : wantMethod;

  const price = room ? (room.hourlyPrice * minutes) / 60 : 0;

  async function book() {
    if (!room || !start) return;
    setPending(true);
    setError(null);
    try {
      const b = await api<Booking>("/bookings", {
        body: {
          kind: "room", spaceId: room.spaceId, startsAt: start,
          endsAt: new Date(new Date(start).getTime() + minutes * MIN).toISOString(),
          attendees, paymentMethod: method, ...(method === "included" ? { subscriptionId: sub!.id } : {}),
        },
      });
      if (method === "online") setToPay(b);
      else {
        toast.success(method === "cash" ? "حُجزت القاعة. ادفع في الاستقبال قبل موعدك." : "حُجزت القاعة من رصيد اشتراكك.");
        router.push("/me");
      }
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  }

  if (toPay) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-4">
          <p className="font-bold">{toPay.spaceName} · {time(toPay.startsAt)}–{time(toPay.endsAt)}</p>
          <PayPanel target={{ bookingId: toPay.id }} amount={toPay.amountDue} payBy={toPay.payBy} cashAllowed={false} onPaid={() => router.push("/me")} />
        </CardContent>
      </Card>
    );
  }

  return (
    <FieldGroup>
      {error !== null && <BookingError error={error} />}
      <Field>
        <FieldLabel htmlFor="room-date">اليوم</FieldLabel>
        <Input id="room-date" type="date" min={today ?? undefined} value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" />
        <FieldDescription>{closed ? "المساحة مغلقة في هذا اليوم." : avail ? `من ${time(avail.opensAt)} إلى ${time(avail.closesAt)}` : "…"}</FieldDescription>
      </Field>

      {!closed && rooms.length > 0 && room && (
        <>
          <Field>
            <FieldLabel>القاعة</FieldLabel>
            <Select value={room.spaceId} onValueChange={(v) => setRoomId(v ?? "")}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {rooms.map((r) => (
                    <SelectItem key={r.spaceId} value={r.spaceId}>{r.name} · حتى {r.capacity} أشخاص · {money(r.hourlyPrice)}/ساعة</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel>المدة</FieldLabel>
            <ToggleGroup variant="outline" value={[String(minutes)]} onValueChange={(v) => v[0] && setMinutes(Number(v[0]))} className="flex-wrap">
              {lengths.map((m) => <ToggleGroupItem key={m} value={String(m)}>{durationText(m)}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>

          <Field>
            <FieldLabel>وقت البدء</FieldLabel>
            {starts.length === 0 ? <FieldDescription>لا يوجد وقت متاح بهذه المدة في هذا اليوم.</FieldDescription> : (
              <ToggleGroup variant="outline" value={[start]} onValueChange={(v) => v[0] && setStart(v[0])} className="flex-wrap justify-start">
                {starts.map((t) => <ToggleGroupItem key={t} value={t} dir="ltr">{time(t)}</ToggleGroupItem>)}
              </ToggleGroup>
            )}
          </Field>

          <Field>
            <FieldLabel htmlFor="attendees">عدد الحضور</FieldLabel>
            <Input id="attendees" type="number" min={1} max={room.capacity} value={attendees} dir="ltr"
              onChange={(e) => setAttendees(Math.max(1, Math.min(room.capacity, Number(e.target.value) || 1)))} />
          </Field>

          <FieldSet>
            <FieldLegend variant="label">الدفع</FieldLegend>
            <RadioGroup value={method} onValueChange={(v) => setMethod(v as typeof method)}>
              {canInclude && (
                <Field orientation="horizontal">
                  <RadioGroupItem value="included" id="pay-included" />
                  <FieldLabel htmlFor="pay-included" className="font-normal">من رصيد اشتراكي (متبقٍ {left} دقيقة)</FieldLabel>
                </Field>
              )}
              <Field orientation="horizontal">
                <RadioGroupItem value="online" id="pay-online" />
                <FieldLabel htmlFor="pay-online" className="font-normal">ادفع الآن ({money(price)})</FieldLabel>
              </Field>
              <Field orientation="horizontal">
                <RadioGroupItem value="cash" id="pay-cash" />
                <FieldLabel htmlFor="pay-cash" className="font-normal">نقدًا في الاستقبال قبل الموعد ({money(price)})</FieldLabel>
              </Field>
            </RadioGroup>
          </FieldSet>

          <Button size="lg" onClick={book} disabled={pending || !start}>
            {pending && <Spinner data-icon="inline-start" />}
            احجز القاعة
          </Button>
        </>
      )}
      {!closed && avail && rooms.length === 0 && <FieldDescription>لا توجد قاعات متاحة للحجز حاليًا.</FieldDescription>}
    </FieldGroup>
  );
}
