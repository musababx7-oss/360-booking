"use client";
// Today's date in Libya time, read only in the browser. While the page is prerendered it is null,
// so the build never freezes a date into the page (Next.js refuses that with cacheComponents).
import { useSyncExternalStore } from "react";
import { localDay } from "@/lib/format";

const noSubscribe = () => () => {};
const serverToday = () => null;

export function useToday(): string | null {
  return useSyncExternalStore(noSubscribe, localDay, serverToday);
}
