import type { Metadata } from "next";
import { Suspense } from "react";
import { PayReturn } from "./pay-return";

export const metadata: Metadata = { title: "نتيجة الدفع" };

export default function Page() {
  return <Suspense><PayReturn /></Suspense>;
}
