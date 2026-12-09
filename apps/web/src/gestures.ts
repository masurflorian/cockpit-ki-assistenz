import { type PointerEvent as ReactPointerEvent, type RefObject, useRef } from "react";

/* Schwellen laut Design (design/claude-design/handoff/DESIGN.md, „Gesten“) */
const SHEET_CLOSE_FRACTION = 0.3; // Chat schließt, wenn über 30 % der Höhe gezogen
const SHEET_CLOSE_VELOCITY = 0.8; // oder schneller als 800 pt/s (hier in px/ms)
const REGISTER_OPEN_PROGRESS = 0.4; // Register öffnet ab 40 % …
const REGISTER_OPEN_VELOCITY = 0.5; // … oder schneller als 500 pt/s
const DRAG_START = 8; // erst ab so vielen Pixeln beginnt eine Wischgeste (Antippen bleibt Antippen)

export const shouldCloseSheet = (dy: number, height: number, velocity: number) =>
  dy > height * SHEET_CLOSE_FRACTION || velocity > SHEET_CLOSE_VELOCITY;

/** progress: wie weit offen (0…1); velocity: Geschwindigkeit in Richtung „öffnen“ (px/ms) */
export const shouldOpenRegister = (progress: number, velocity: number) =>
  progress > REGISTER_OPEN_PROGRESS || velocity > REGISTER_OPEN_VELOCITY;

/**
 * Ergebnis nach dem Loslassen. Öffnen: ab 40 % oder schnell genug. Schließen: bleibt nur offen, wenn
 * weniger als 40 % zugezogen wurde und der Finger nicht schnell zum Schließen gewischt hat.
 */
export const registerStaysOpen = (mode: "open" | "close", progress: number, velocity: number) =>
  mode === "open"
    ? shouldOpenRegister(progress, velocity)
    : progress >= 1 - REGISTER_OPEN_PROGRESS && velocity > -REGISTER_OPEN_VELOCITY;

/** Nach dem Zustandswechsel die Zwischenwerte entfernen, damit die CSS-Übergänge vom Fingerpunkt aus laufen */
const afterCommit = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

type Pointer = ReactPointerEvent<HTMLElement>;

/** Chat-Sheet: an Griff/Kopfzeile nach unten ziehen. Folgt dem Finger, schließt oder federt zurück. */
export function useSheetDrag(sheetRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const s = useRef({ id: -1, startY: 0, lastY: 0, lastT: 0, v: 0, dy: 0, dragging: false });

  const finish = (cancel: boolean) => {
    const st = s.current;
    const wasDragging = st.dragging;
    st.dragging = false;
    st.id = -1;
    const el = sheetRef.current;
    if (!wasDragging || !el) return;
    if (!cancel && shouldCloseSheet(st.dy, el.offsetHeight, st.v)) {
      el.style.transition = ""; // die CSS-Klasse bringt den Chat mit 480 ms weg
      onClose();
      afterCommit(() => {
        el.style.transform = "";
      });
    } else {
      el.style.transition = "transform 0.3s var(--ease-spring)";
      el.style.transform = "";
      setTimeout(() => {
        el.style.transition = "";
      }, 320);
    }
  };

  return {
    onPointerDown: (e: Pointer) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      s.current = {
        id: e.pointerId,
        startY: e.clientY,
        lastY: e.clientY,
        lastT: performance.now(),
        v: 0,
        dy: 0,
        dragging: false,
      };
    },
    onPointerMove: (e: Pointer) => {
      const st = s.current;
      if (e.pointerId !== st.id) return;
      const dy = Math.max(0, e.clientY - st.startY);
      if (!st.dragging) {
        if (dy < DRAG_START) return;
        st.dragging = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      const now = performance.now();
      const dt = now - st.lastT;
      if (dt > 0) {
        st.v = 0.6 * ((e.clientY - st.lastY) / dt) + 0.4 * st.v;
        st.lastY = e.clientY;
        st.lastT = now;
      }
      st.dy = dy;
      const el = sheetRef.current;
      if (el) {
        el.style.transition = "none";
        el.style.transform = `translateY(${dy}px)`;
      }
    },
    onPointerUp: () => finish(false),
    onPointerCancel: () => finish(true),
  };
}

/**
 * Register (Seitenleiste) auf- und zuwischen. Beim Ziehen bewegen sich Inhalt und Register gemeinsam.
 * `edge`: vom rechten Rand ziehen öffnet; `panel`: nach rechts ziehen schließt.
 */
export function useRegisterDrag({
  setOpen,
  shellRef,
  registerRef,
}: {
  setOpen: (open: boolean) => void;
  shellRef: RefObject<HTMLElement | null>;
  registerRef: RefObject<HTMLElement | null>;
}) {
  const s = useRef({
    id: -1,
    startX: 0,
    lastX: 0,
    lastT: 0,
    v: 0,
    p: 0,
    dragging: false,
    mode: "open" as "open" | "close",
  });
  const suppress = useRef(false);

  // Breite des Blatts aus dem Token (--nav-sheet-w, 320), falls das Element noch keine Breite hat
  const width = () =>
    registerRef.current?.offsetWidth ||
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--nav-sheet-w"),
    ) ||
    320;

  const apply = (p: number) => {
    const shell = shellRef.current;
    const reg = registerRef.current;
    if (!shell || !reg) return;
    shell.style.transition = "none";
    shell.style.transform = `translateX(${-p * width()}px)`;
    reg.style.transition = "none";
    reg.style.visibility = "visible";
    reg.style.transform = `translateX(${(1 - p) * 100}%)`;
  };

  const finish = (cancel: boolean) => {
    const st = s.current;
    const wasDragging = st.dragging;
    st.dragging = false;
    st.id = -1;
    if (!wasDragging) return;
    suppress.current = true; // das „click“ nach dem Wischen soll nichts auslösen
    setTimeout(() => {
      suppress.current = false;
    }, 60);
    const shell = shellRef.current;
    const reg = registerRef.current;
    // Offen bleiben/werden: beim Öffnen ab Schwelle; beim Schließen nur, wenn zu wenig gezogen
    const goOpen = cancel ? st.mode === "close" : registerStaysOpen(st.mode, st.p, st.v);
    if (shell) shell.style.transition = "transform 0.42s var(--ease-push)";
    if (reg) reg.style.transition = "transform 0.42s var(--ease-push), visibility 0s 0.42s";
    setOpen(goOpen);
    afterCommit(() => {
      if (shell) shell.style.transform = "";
      if (reg) {
        reg.style.transform = "";
        reg.style.visibility = "";
      }
      setTimeout(() => {
        if (shell) shell.style.transition = "";
        if (reg) reg.style.transition = "";
      }, 450);
    });
  };

  const handlers = (mode: "open" | "close") => ({
    onPointerDown: (e: Pointer) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      s.current = {
        id: e.pointerId,
        startX: e.clientX,
        lastX: e.clientX,
        lastT: performance.now(),
        v: 0,
        p: mode === "open" ? 0 : 1,
        dragging: false,
        mode,
      };
    },
    onPointerMove: (e: Pointer) => {
      const st = s.current;
      if (e.pointerId !== st.id || st.mode !== mode) return;
      // Richtung „öffnen“ ist nach links, „schließen“ nach rechts
      const dx = mode === "open" ? st.startX - e.clientX : e.clientX - st.startX;
      if (!st.dragging) {
        if (dx < DRAG_START) return;
        st.dragging = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      const now = performance.now();
      const dt = now - st.lastT;
      if (dt > 0) {
        const step = mode === "open" ? st.lastX - e.clientX : e.clientX - st.lastX;
        // Geschwindigkeit immer in Richtung „öffnen“ (beim Schließen negativ)
        const toward = mode === "open" ? step / dt : -step / dt;
        st.v = 0.6 * toward + 0.4 * st.v;
        st.lastX = e.clientX;
        st.lastT = now;
      }
      st.p = clamp01(mode === "open" ? dx / width() : 1 - dx / width());
      apply(st.p);
    },
    onPointerUp: () => finish(false),
    onPointerCancel: () => finish(true),
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (suppress.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  });

  return { edge: handlers("open"), panel: handlers("close") };
}
