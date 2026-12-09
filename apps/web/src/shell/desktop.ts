import { useEffect, useState } from "react";

/** Ab dieser Breite: Seitenleiste | Inhalt | Chat-Spalte */
export const DESKTOP_QUERY = "(min-width: 1000px)";

export function useDesktop(): boolean {
  const [desk, setDesk] = useState(() => matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const mq = matchMedia(DESKTOP_QUERY);
    const on = () => setDesk(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return desk;
}
