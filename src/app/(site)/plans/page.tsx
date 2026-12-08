import type { Metadata } from "next";
import { Suspense } from "react";
import { PlansPage } from "./plans-page";

export const metadata: Metadata = { title: "الخطط والأسعار" };

export default function Page() {
  return <Suspense><PlansPage /></Suspense>;
}
