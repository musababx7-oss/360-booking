"use client";
// The signed-in member, read from /api/v1/me. Without a session it sends the visitor to /login and back here after.
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import type { Me } from "@/lib/types";

export function useMe({ required = true } = {}) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const path = usePathname();

  const load = useCallback(async () => {
    try {
      setMe(await api<Me>("/me"));
    } catch (e) {
      setMe(null);
      if (required && e instanceof ApiError && e.status === 401) router.replace(`/login?next=${encodeURIComponent(path + window.location.search)}`);
    } finally {
      setLoading(false);
    }
  }, [required, router, path]);

  useEffect(() => {
    let live = true;
    api<Me>("/me").then((m) => live && setMe(m), (e) => {
      if (!live) return;
      if (required && e instanceof ApiError && e.status === 401) router.replace(`/login?next=${encodeURIComponent(path + window.location.search)}`);
    }).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [required, router, path]);
  return { me, loading, reload: load };
}
