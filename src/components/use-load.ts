"use client";
// Reads one API path and keeps it fresh: { data, error, reload }. `null` path waits.
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";

export function useLoad<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: ApiError | null }>({ path: null, data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path).then(
      (data) => live && setState({ path, data, error: null }),
      (e) => live && setState({ path, data: null, error: e instanceof ApiError ? e : new ApiError(0, "internal", "") }),
    );
    return () => { live = false; };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, error: fresh ? state.error : null, reload };
}
