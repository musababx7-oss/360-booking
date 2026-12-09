"use client";
import { FadeUp } from "@/components/motion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/components/use-me";
import { useT } from "@/components/lang";
import { RoomBooking } from "./room-booking";
import { SeatBooking } from "./seat-booking";

export function BookPage() {
  const { me } = useMe();
  const t = useT();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <FadeUp className="mb-8 flex flex-col gap-2">
        <h1 className="text-4xl">{t("احجز", "Book")}</h1>
        <p className="font-light text-muted-foreground">{t("مقعد من اشتراكك ليوم كامل، أو قاعة اجتماعات بالساعة.", "A seat from your subscription for a full day, or a meeting room by the hour.")}</p>
      </FadeUp>
      {!me ? <Skeleton className="h-96 rounded-lg" /> : (
        <Tabs defaultValue="seat">
          <TabsList className="w-full">
            <TabsTrigger value="seat">{t("مقعد", "Seat")}</TabsTrigger>
            <TabsTrigger value="room">{t("قاعة اجتماعات", "Meeting room")}</TabsTrigger>
          </TabsList>
          <TabsContent value="seat" className="pt-6"><SeatBooking /></TabsContent>
          <TabsContent value="room" className="pt-6"><RoomBooking /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}
