import type { Metadata } from "next";
import { Desk } from "./desk";

export const metadata: Metadata = { title: "الاستقبال" };

export default function Page() {
  return <Desk />;
}
