import type { Metadata } from "next";
import { HoursAdmin } from "./hours-admin";

export const metadata: Metadata = { title: "الدوام والعطل" };

export default function Page() {
  return <HoursAdmin />;
}
