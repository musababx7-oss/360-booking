import type { Metadata } from "next";
import { Overview } from "./overview";

export const metadata: Metadata = { title: "الإدارة" };

export default function Page() {
  return <Overview />;
}
