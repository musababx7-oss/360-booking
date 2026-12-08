import type { Metadata } from "next";
import { MemberOnly } from "@/components/member-only";
import { MePage } from "./me-page";

export const metadata: Metadata = { title: "حسابي" };

export default function Page() {
  return <MemberOnly><MePage /></MemberOnly>;
}
