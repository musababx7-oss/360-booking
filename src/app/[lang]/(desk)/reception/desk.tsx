"use client";
// The reception desk: today, the door screen members scan, a person's card, and the cash shift.
import { useState } from "react";
import { CalendarDaysIcon, QrCodeIcon, UserSearchIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/components/lang";
import { useMe } from "@/components/use-me";
import { api } from "@/lib/api";
import type { MemberDetail, UserHit } from "@/lib/types";
import { MemberSearch } from "./member";
import { Door } from "./door";
import { NotYourArea } from "@/components/not-your-area";
import { ShiftBar, ShiftProvider } from "./shift";
import { Today } from "./today";

export function Desk() {
  const t = useT();
  const { me } = useMe();
  const [tab, setTab] = useState("today");
  const [picked, setPicked] = useState<UserHit | null>(null);

  if (!me) return <div className="mx-auto max-w-6xl p-6"><Skeleton className="h-[60vh] rounded-lg" /></div>;
  if (me.role !== "reception") return <NotYourArea role={me.role} />;

  // Opening a name from today's list shows that person's card.
  async function openMember(userId: string) {
    const d = await api<MemberDetail>(`/reception/users/${userId}`).catch(() => null);
    if (d) { setPicked(d.user); setTab("member"); }
  }

  return (
    <ShiftProvider>
      <div className="mx-auto flex max-w-6xl flex-col gap-6 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl">{t(`أهلًا ${me.name}`, `Hello, ${me.name}`)}</h1>
          <ShiftBar />
        </div>
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
          <TabsList>
            <TabsTrigger value="today"><CalendarDaysIcon />{t("اليوم", "Today")}</TabsTrigger>
            <TabsTrigger value="door"><QrCodeIcon />{t("شاشة الدخول", "Door screen")}</TabsTrigger>
            <TabsTrigger value="member"><UserSearchIcon />{t("الأعضاء", "Members")}</TabsTrigger>
          </TabsList>
          <TabsContent value="today" className="pt-4"><Today onOpenMember={openMember} /></TabsContent>
          <TabsContent value="door" className="pt-4"><Door /></TabsContent>
          <TabsContent value="member" className="pt-4"><MemberSearch picked={picked} onPick={setPicked} /></TabsContent>
        </Tabs>
      </div>
    </ShiftProvider>
  );
}
