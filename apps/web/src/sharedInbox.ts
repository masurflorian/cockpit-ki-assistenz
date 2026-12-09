import { useEffect, useRef } from "react";
import { api, type SharedItem } from "./api";
import type { Attachment } from "./attach";

/** Anhang für den Chat: Fotos/PDFs als Dokument aus der Ablage, Text und Links als „Geteilt“ */
export function sharedAttachment(it: SharedItem): Attachment {
  if (it.kind === "datei" && it.documentId)
    return {
      kind: "dokument",
      label: it.title ?? "Dokument",
      detail: "vom iPhone geteilt",
      ref: it.documentId,
    };
  return {
    kind: "geteilt",
    label:
      it.title ??
      (it.kind === "link" ? "Link" : it.kind === "sprache" ? "Sprachnachricht" : "Text"),
    detail:
      it.kind === "link"
        ? "Link"
        : it.kind === "sprache"
          ? "Sprachnachricht, abgeschrieben"
          : "Text",
    ref: it.id,
  };
}

/**
 * Beim Öffnen der App und bei jeder Rückkehr in sie: das zuletzt vom iPhone Geteilte an den Chat hängen und den
 * Chat öffnen. Ältere offene Einträge kommen beim nächsten Mal dran (Hinweis per `onMore`).
 */
export function useSharedInbox(discuss: (a: Attachment) => void, onMore: (n: number) => void) {
  const busy = useRef(false);
  const cb = useRef({ discuss, onMore });
  cb.current = { discuss, onMore };
  useEffect(() => {
    const check = async () => {
      if (busy.current || document.visibilityState !== "visible") return;
      busy.current = true;
      try {
        const open = await api.teilenOffen();
        const first = open[0];
        if (!first) return;
        await api.teilenGeoeffnet(first.id);
        cb.current.discuss(sharedAttachment(first));
        if (open.length > 1) cb.current.onMore(open.length - 1);
      } catch {
        // offline oder alter Server: beim nächsten Mal
      } finally {
        busy.current = false;
      }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);
}
