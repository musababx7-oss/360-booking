"use client";
// Booking, the account pages and the entry pass are not for the manager account.
import { NotYourArea } from "@/components/not-your-area";
import { useMe } from "@/components/use-me";
import { canBook } from "@/lib/roles";

export function MemberOnly({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  if (me && !canBook(me.role)) return <NotYourArea role={me.role} />;
  return children;
}
