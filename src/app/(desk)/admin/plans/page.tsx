import type { Metadata } from "next";
import { PlansAdmin } from "./plans-admin";

export const metadata: Metadata = { title: "الخطط والأسعار" };

export default function Page() {
  return <PlansAdmin />;
}
