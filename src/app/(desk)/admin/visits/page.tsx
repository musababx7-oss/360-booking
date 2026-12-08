import type { Metadata } from "next";
import { VisitsAdmin } from "./visits-admin";

export const metadata: Metadata = { title: "مراجعة الزيارات" };

export default function Page() {
  return <VisitsAdmin />;
}
