import { createContext, useContext, useEffect } from "react";

/** Seiten melden hier, was genau offen ist (z. B. eine Notiz), damit Frieda es im Chat weiß. */
export const PageDetailContext = createContext<(detail: string) => void>(() => undefined);

export function usePageDetail(detail: string | undefined) {
  const set = useContext(PageDetailContext);
  useEffect(() => {
    set(detail ?? "");
    return () => set("");
  }, [detail, set]);
}

/** Woher kommt das Dokument: Kamera, Fotogalerie oder Dateien (PDF) */
export type PickKind = "scannen" | "kamera" | "galerie" | "dokument";

/** Aktionen, die jede Seite am Chat auslösen kann. */
export const ChatActionsContext = createContext<{
  ask: (text: string) => void;
  /** Seite der App öffnen (am Handy schließt sich der Chat) */
  open: (path: string) => void;
  /**
   * Foto oder PDF auswählen und ablegen: aus dem Chat hängt es an der nächsten Nachricht, aus der Ablage
   * („ablage“) folgt die Karte „Neues Dokument“ mit dem Vorschlag
   */
  pickDocument: (kind: PickKind, target?: "chat" | "ablage") => void;
  /** Chat öffnen, ohne etwas zu senden */
  openChat?: () => void;
  /** Mit der Assistentin über ein Objekt sprechen: es hängt an der nächsten Nachricht */
  discuss?: (a: import("./attach").Attachment) => void;
}>({
  ask: () => undefined,
  open: () => undefined,
  pickDocument: () => undefined,
});

/** Name der Assistentin aus den Einstellungen (nie fest im Text, siehe CLAUDE.md). */
export const AssistantNameContext = createContext("Assistentin");
export const useAssistantName = () => useContext(AssistantNameContext);

/** Kurze Meldung oben („Gespeichert“) */
export const ToastContext = createContext<(text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);
