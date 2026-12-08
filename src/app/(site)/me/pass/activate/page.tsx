import type { Metadata } from "next";
import { MemberOnly } from "@/components/member-only";
import { Suspense } from "react";
import { Activate } from "./activate";

export const metadata: Metadata = { title: "تفعيل الهاتف للحضور" };

export default function Page() {
  return <MemberOnly><Suspense><Activate /></Suspense></MemberOnly>;
}
