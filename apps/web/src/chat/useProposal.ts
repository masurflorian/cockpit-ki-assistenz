import { useCallback, useEffect, useState } from "react";
import { api, bumpData, useApi } from "../api";
import type { CardState } from "./ChatCard";

/**
 * Zustand eines Vorschlags (Karte im Chat). Der Server ist die Wahrheit: Ein zweites Gerät sieht nach
 * `bumpData()` dieselbe Karte als erledigt. Der Klick auf die Karte ist die Freigabe.
 */
export function useProposal(proposalId: string) {
  const info = useApi(() => api.vorschlag(proposalId), [proposalId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const proposal = info.data;
  let state: CardState = "open";
  if (busy) state = "busy";
  else if (error) state = "error";
  else if (proposal?.status === "accepted") state = "done";
  else if (proposal?.status === "declined") state = "declined";
  else if (!online) state = "offline";

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError("");
      try {
        await action();
        await info.refresh();
        bumpData();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Fehler");
      } finally {
        setBusy(false);
      }
    },
    [info],
  );

  return {
    state,
    proposal,
    result: proposal?.result ?? null,
    error,
    accept: (body?: { selected: number[] }) => run(() => api.vorschlagAnnehmen(proposalId, body)),
    decline: () => run(() => api.vorschlagAblehnen(proposalId)),
    refresh: info.refresh,
  };
}
