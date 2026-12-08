import type { Metadata } from "next";
import { SpacesAdmin } from "./spaces-admin";

export const metadata: Metadata = { title: "المقاعد والقاعات" };

export default function Page() {
  return <SpacesAdmin />;
}
