"use client";
// Shows why the fingerprint step cannot run on this page, instead of a prompt that silently fails.
import { useSyncExternalStore } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { passkeyBlocker } from "@/lib/passkey";

const noSubscribe = () => () => {};

export function usePasskeyBlocker() {
  return useSyncExternalStore(noSubscribe, passkeyBlocker, () => null);
}

export function PasskeyBlocked({ reason }: { reason: string }) {
  return (
    <Alert>
      <ShieldAlertIcon />
      <AlertTitle>لا يمكن استعمال البصمة هنا</AlertTitle>
      <AlertDescription>{reason}</AlertDescription>
    </Alert>
  );
}
