import type { Metadata } from "next";
import { MemberOnly } from "@/components/member-only";
import { Suspense } from "react";
import { Tap } from "./tap";

export const metadata: Metadata = { title: "تسجيل الحضور" };

export default function Page() {
  return <MemberOnly><Suspense><Tap /></Suspense></MemberOnly>;
}
