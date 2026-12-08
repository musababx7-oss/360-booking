import type { Metadata } from "next";
import { SettingsAdmin } from "./settings-admin";

export const metadata: Metadata = { title: "الإعدادات والاسترداد" };

export default function Page() {
  return <SettingsAdmin />;
}
