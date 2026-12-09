import { useEffect, useState } from "react";

/**
 * Höhe der eingeblendeten Tastatur (visualViewport). In der Home-Bildschirm-App schiebt iOS
 * feste Elemente nicht hoch; deshalb wird `--kb` gesetzt und der Chat sitzt 8 pt über der Tastatur.
 * Gibt zurück, ob die Tastatur offen ist. iOS meldet die Höhe in der Home-Bildschirm-App manchmal nicht
 * (es scrollt stattdessen die Seite); deshalb zählt am Handy auch ein Tippfeld mit Fokus als „Tastatur offen“.
 */
export function useKeyboardInset(): boolean {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  // iOS setzt den Cursor beim Fokus; schiebt sich der Chat danach nach oben, bleibt er an der alten Stelle
  // stehen. Cursor-Position nach dem Verschieben neu setzen, damit iOS ihn neu zeichnet.
  useEffect(() => {
    if (!open && !typing) return;
    const redraw = () => {
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
        try {
          const { selectionStart: a, selectionEnd: b } = el;
          el.setSelectionRange(0, 0);
          el.setSelectionRange(a, b);
        } catch {
          // Feldtypen ohne Auswahl (z. B. Zahl) brauchen das nicht
        }
      }
    };
    const timers = [80, 350, 700].map((ms) => window.setTimeout(redraw, ms));
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [open, typing]);
  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement &&
        !["checkbox", "radio", "button", "file"].includes(el.type));
    const onIn = (e: FocusEvent) => setTyping(isField(e.target));
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      // Kleine Abweichungen (Adressleiste) sind keine Tastatur
      const real = kb > 120 ? kb : 0;
      document.documentElement.style.setProperty("--kb", `${real}px`);
      setOpen(real > 0);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      document.documentElement.style.removeProperty("--kb");
    };
  }, []);
  return open || typing;
}

/**
 * iOS-Home-Bildschirm-App: Das Fenster ist um die Statusleiste kürzer als der Bildschirm (gemessen:
 * Bildschirm 874, Fenster 812, Sicherheitszone oben 62), obwohl die Seite oben darunter beginnt.
 * Die Lücke wird als `--vgap` gesetzt; der Rahmen reicht um sie weiter nach unten. iOS zeichnet dort
 * nur scrollbaren Inhalt, deshalb klebt die Chat-Leiste im Scrollbereich (siehe App.tsx).
 * Nur in der installierten App im Hochformat; sonst 0.
 */
export function viewportGap(): number {
  const standalone =
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!standalone || !matchMedia("(orientation: portrait)").matches) return 0;
  const gap = Math.round(screen.height - window.innerHeight);
  return gap > 0 && gap <= 100 ? gap : 0; // größere Werte wären Tastatur o. Ä.
}

export function useViewportGap(): void {
  useEffect(() => {
    const root = document.documentElement;
    const update = () => root.style.setProperty("--vgap", `${viewportGap()}px`);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      root.style.removeProperty("--vgap");
    };
  }, []);
}
