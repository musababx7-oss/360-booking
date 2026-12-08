import type { Metadata } from "next";
import { MemberOnly } from "@/components/member-only";
import { PassPage } from "./pass-page";

export const metadata: Metadata = { title: "بطاقة الدخول" };

export default function Page() {
  return <MemberOnly><PassPage /></MemberOnly>;
}
