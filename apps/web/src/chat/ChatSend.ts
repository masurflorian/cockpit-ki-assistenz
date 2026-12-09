import { createContext, useContext } from "react";

/**
 * Lässt eine Karte im Chat eine Nachricht an die Assistentin schicken (z. B. „Recherche fertig“).
 * Liefert false, wenn sie gerade antwortet und die Nachricht nicht gesendet wurde.
 */
export const ChatSendContext = createContext<((text: string) => boolean) | null>(null);

export const useChatSend = () => useContext(ChatSendContext);
