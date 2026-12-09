import { type RefObject, useEffect } from "react";

/** Ab so viel waagrechter Strecke zählt eine Bewegung als Wischen */
export const SWIPE_MIN = 60;

/**
 * Wischen deutlich waagrecht (mindestens 60 px und mehr waagrecht als senkrecht)? Senkrechtes Scrollen,
 * Filter-Chips (eigene Scrollleiste) und Eingabefelder bleiben unberührt.
 */
export function swipeDirection(dx: number, dy: number): 1 | -1 | null {
  if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 1 : -1;
}

const ignored = (t: EventTarget | null, own: boolean) =>
  t instanceof Element &&
  Boolean(
    t.closest(own ? "input, textarea, select" : "input, textarea, select, .fchips, [data-noswipe]"),
  );

/**
 * Wischen auf einem Element: nach links → onSwipe(1), nach rechts → onSwipe(-1). Bereiche mit `data-noswipe`
 * wischen nicht zwischen Themen; `own` ist für so einen Bereich selbst (z. B. Monate im Kalender).
 */
export function useSwipe(
  ref: RefObject<HTMLElement | null>,
  onSwipe: (dir: 1 | -1) => void,
  own = false,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      start =
        t && e.touches.length === 1 && !ignored(e.target, own)
          ? { x: t.clientX, y: t.clientY }
          : null;
    };
    const up = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!start || !t) return;
      const dir = swipeDirection(t.clientX - start.x, t.clientY - start.y);
      start = null;
      if (dir) onSwipe(dir);
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchend", up, { passive: true });
    return () => {
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchend", up);
    };
  }, [ref, onSwipe, own]);
}
