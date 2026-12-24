import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../../../lib/errors";
import { store } from "../../../lib/agents/store";
import { listen, setTransport } from "../../../lib/transport";
import { establishSession } from "../../session";
import type { Bootstrap } from "../../session";
import { createWebSocketTransport } from "../../transport";

export function useRemoteBootstrap() {
  const [session, setSession] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState<"open" | "closed">("open");
  const wasClosed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const body = await establishSession();
        setTransport(createWebSocketTransport(setConnection));
        if (!cancelled) setSession(body);
      } catch (error_) {
        if (!cancelled) setError(errorMessage(error_));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (connection === "closed") wasClosed.current = true;
    if (connection === "open" && wasClosed.current) {
      wasClosed.current = false;
      void store.refreshProjects();
      void store.refreshThreads();
      const active = store.getSnapshot().activeThreadId;
      if (active) void store.openThread(active);
    }
  }, [connection]);

  useEffect(() => {
    if (!session) return;
    let dispose: (() => void) | undefined;
    void listen("remote://reconnected", () => {
      void store.refreshProjects();
      void store.refreshThreads();
      const active = store.getSnapshot().activeThreadId;
      if (active) void store.openThread(active);
    }).then((next) => {
      dispose = next;
    });
    return () => dispose?.();
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const params = new URLSearchParams(window.location.search);
    const threadId = params.get("thread");
    if (!threadId) return;
    void store.openThread(threadId);
    params.delete("thread");
    const query = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, [session]);

  return { session, error, connection };
}
