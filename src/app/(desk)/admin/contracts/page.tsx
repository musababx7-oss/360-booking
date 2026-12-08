import type { Metadata } from "next";
import { ContractsAdmin } from "./contracts-admin";

export const metadata: Metadata = { title: "العقد" };

export default function Page() {
  return <ContractsAdmin />;
}
