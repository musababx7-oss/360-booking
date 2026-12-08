import type { Metadata } from "next";
import { StrikesAdmin } from "./strikes-admin";

export const metadata: Metadata = { title: "الإنذارات" };

export default function Page() {
  return <StrikesAdmin />;
}
