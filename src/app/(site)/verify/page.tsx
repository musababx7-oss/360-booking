import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifySteps } from "./verify-steps";

export const metadata: Metadata = { title: "تأكيد الحساب" };

export default function VerifyPage() {
  return <Suspense><VerifySteps /></Suspense>;
}
