"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

/**
 * Loads data for one site (or, with siteId null, for a wider scope the database already limits by RLS) and reloads it
 * when any of the given tables changes (Supabase Realtime), with a slow poll only as a safety net. Never needs a reload.
 * `refreshKey` reloads when what the loader depends on changes (e.g. the water systems in scope).
 */
export function useLive<T>(siteId: string | null, tables: string[], loader: () => Promise<T>, refreshKey = "") {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(loader);
  useEffect(() => {
    run.current = loader;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await run.current());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  const key = tables.join(",");
  // Two sections of one screen may watch the same table; each needs its own channel (Supabase reuses a channel by name).
  const instance = useId();

  useEffect(() => {
    const db = getSupabase()!;
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 300);
    };
    schedule();
    const channel = db.channel(`live-${siteId ?? "scope"}-${key}-${instance}`);
    for (const table of key.split(",")) {
      const filter = !siteId || table === "notification_templates" ? undefined : `site_id=eq.${siteId}`;
      channel.on("postgres_changes", { event: "*", schema: "public", table, ...(filter ? { filter } : {}) }, schedule);
    }
    channel.subscribe();
    const poll = setInterval(schedule, 60_000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      clearInterval(poll);
      db.removeChannel(channel);
    };
  }, [siteId, key, instance, reload, refreshKey]);

  return { data, failed, reload };
}

/** Throws on a Supabase error so useLive shows the failure instead of empty data. */
export function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return (result.data ?? ([] as unknown)) as T;
}
