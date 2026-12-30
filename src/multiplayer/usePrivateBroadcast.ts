import { useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "../services/supabase";

export function usePrivateBroadcast(
  topic: string | null, event: "room_sync" | "match_sync" | "queue_sync", refresh: () => void, reconnectKey = 0,
) {
  const [status, setStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const latest = useRef(refresh);
  const previousRemoval = useRef<Promise<void>>(Promise.resolve());
  latest.current = refresh;

  useEffect(() => {
    if (!topic) return;
    let active = true;
    setStatus("connecting");
    const sync = () => { if (active) latest.current(); };
    const onVisibility = () => { if (!document.hidden) sync(); };
    const interrupted = () => { if (active) setStatus("disconnected"); };
    const subscription = previousRemoval.current.then(() => getSupabaseClient()).then((client) => {
      if (!active || !client) return;
      // Supabase maintains the socket JWT when it refreshes the Auth session.
      // Private topic membership is checked by RLS on join.
      const channel = client.channel(topic, { config: { private: true } })
        .on("broadcast", { event }, sync)
        .subscribe((next) => {
          if (!active) return;
          if (next === "SUBSCRIBED") {
            setStatus("connected");
            sync();
          } else if (next === "CHANNEL_ERROR" || next === "TIMED_OUT" || next === "CLOSED") {
            interrupted();
          }
        });
      return async () => { await client.removeChannel(channel); };
    }).catch(interrupted);
    window.addEventListener("online", sync);
    window.addEventListener("offline", interrupted);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      previousRemoval.current = subscription.then(async (remove) => { await remove?.(); }).catch(() => {});
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", interrupted);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [topic, event, reconnectKey]);

  return status;
}
