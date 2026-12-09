/** Schriftgröße pro Gerät (nicht am Server): „normal“ oder „klein“, gespeichert im Browser. */
export type TextSize = "normal" | "klein";

const KEY = "cockpit-schrift";

export function readTextSize(): TextSize {
  try {
    return localStorage.getItem(KEY) === "klein" ? "klein" : "normal";
  } catch {
    return "normal";
  }
}

export function applyTextSize(size: TextSize): void {
  if (size === "klein") document.documentElement.dataset.schrift = "klein";
  else delete document.documentElement.dataset.schrift;
}

export function saveTextSize(size: TextSize): void {
  try {
    if (size === "klein") localStorage.setItem(KEY, size);
    else localStorage.removeItem(KEY);
  } catch {
    // privater Modus o. Ä.: gilt dann nur bis zum Neuladen
  }
  applyTextSize(size);
}
