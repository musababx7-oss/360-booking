"use client";
// Shows why the fingerprint step cannot run on this page, instead of a prompt that silently fails.
import { useSyncExternalStore } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useT } from "@/components/lang";
import { passkeyBlocker } from "@/lib/passkey";

const noSubscribe = () => () => {};

export function usePasskeyBlocker() {
  return useSyncExternalStore(noSubscribe, passkeyBlocker, () => null);
}

export function PasskeyBlocked({ reason }: { reason: string }) {
  const t = useT();
  return (
    <Alert>
      <ShieldAlertIcon />
      <AlertTitle>{t("لا يمكن استعمال البصمة هنا", "Fingerprint can't be used here")}</AlertTitle>
      <AlertDescription>{reason}</AlertDescription>
    </Alert>
  );
}
