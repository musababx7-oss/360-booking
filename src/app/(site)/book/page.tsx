import type { Metadata } from "next";
import { MemberOnly } from "@/components/member-only";
import { BookPage } from "./book-page";

export const metadata: Metadata = { title: "احجز" };

export default function Page() {
  return <MemberOnly><BookPage /></MemberOnly>;
}
