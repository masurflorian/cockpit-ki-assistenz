import {
  createContext,
  type MouseEvent,
  type PointerEvent,
  useContext,
  useEffect,
  useRef,
} from "react";
import { haptic } from "./api";
import { useAssistantName } from "./context";

/**
 * Long press (phone) or right click (desktop) on an object in the app attaches it to the next
 * chat message: "Mit Frieda besprechen". The attachment travels as a first line of the message
 * text ("[Bezug: …]"), so the assistant also knows it in later turns and the server needs no
 * extra field. The chat bubble shows it as a chip instead of the raw line.
 */
export type AttachKind =
  | "todo"
  | "einkauf"
  | "termin"
  | "tag"
  | "notiz"
  | "aktivitaet"
  | "dokument"
  | "vertrag"
  | "rezept"
  | "essen"
  | "liste"
  | "mail"
  | "nachricht"
  | "geteilt";

export type Attachment = {
  kind: AttachKind;
  /** Shown on the chip and in the menu, e.g. the todo title */
  label: string;
  /** Extra facts for the assistant (due date, time, topic) */
  detail?: string;
  /** Id for the assistant's tools (todo id, event id, note slug …) */
  ref?: string;
};

export const KIND_LABEL: Record<AttachKind, string> = {
  todo: "Todo",
  einkauf: "Einkauf",
  termin: "Termin",
  tag: "Tag",
  notiz: "Notiz",
  aktivitaet: "Aktivität",
  dokument: "Dokument",
  vertrag: "Vertrag",
  rezept: "Rezept",
  essen: "Essen",
  liste: "Liste",
  mail: "Mail",
  nachricht: "Nachricht",
  geteilt: "Geteilt",
};

const clean = (s: string) =>
  s
    .replace(/[[\]\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** First line of the message text that carries the attachment. */
export function attachmentLine(a: Attachment): string {
  const parts = [`${KIND_LABEL[a.kind]} „${clean(a.label)}“`];
  if (a.detail) parts.push(clean(a.detail));
  if (a.ref) parts.push(`id ${clean(a.ref)}`);
  return `[Bezug: ${parts.join(" · ")}]`;
}

const LINE = /^\[Bezug: ([^\]\n]*)\]\n?/;

/** Splits a sent message into the attachment chip text and the rest. */
export function parseAttachment(text: string): { chip: string | null; rest: string } {
  const m = LINE.exec(text);
  if (!m?.[1]) return { chip: null, rest: text };
  // Chip shows "Todo „Steuer“" without detail and id
  const chip = m[1].split(" · ")[0] ?? m[1];
  return { chip, rest: text.slice(m[0].length) };
}

export type AttachMenuState = { attachment: Attachment; x?: number; y?: number } | null;

export const AttachContext = createContext<(state: AttachMenuState) => void>(() => undefined);

const PRESS_MS = 500;
const MOVE_TOLERANCE = 10;

/**
 * Returns a function that gives an element the long-press behaviour for one attachment:
 * long press with a finger (500 ms, cancelled by moving or scrolling) or right click with the
 * mouse opens the menu. The click that follows a long press is swallowed, so the row does not
 * also open its editor. One factory serves a whole list (only one press at a time).
 */
export function useAttachProps() {
  const openMenu = useContext(AttachContext);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  // Stop a pending timer when the list unmounts
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (attachment: Attachment | null) =>
    attachment
      ? {
          "data-attachable": "",
          onPointerDown: (e: PointerEvent) => {
            if (e.pointerType === "mouse" || e.button > 0) return;
            cancel();
            fired.current = false;
            start.current = { x: e.clientX, y: e.clientY };
            timer.current = setTimeout(() => {
              timer.current = null;
              fired.current = true;
              haptic();
              openMenu({ attachment });
            }, PRESS_MS);
          },
          onPointerMove: (e: PointerEvent) => {
            const s = start.current;
            if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE) cancel();
          },
          onPointerUp: cancel,
          onPointerCancel: cancel,
          onPointerLeave: cancel,
          onClickCapture: (e: MouseEvent) => {
            if (!fired.current) return;
            fired.current = false;
            e.preventDefault();
            e.stopPropagation();
          },
          onContextMenu: (e: MouseEvent) => {
            // Finger: suppress the system menu (the long press timer opens ours).
            // Mouse: right click opens our menu at the pointer.
            e.preventDefault();
            if (fired.current || timer.current) return;
            openMenu({ attachment, x: e.clientX, y: e.clientY });
          },
        }
      : {};
}

/** Small menu after a long press: "Mit … besprechen" (calendar day: "Termin … planen"). */
export function AttachMenu({
  state,
  onClose,
  onDiscuss,
}: {
  state: AttachMenuState;
  onClose: () => void;
  onDiscuss: (a: Attachment) => void;
}) {
  const name = useAssistantName();
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!state) return;
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, onClose]);
  if (!state) return null;
  const a = state.attachment;
  const atPointer = state.x !== undefined && state.y !== undefined;
  return (
    <>
      <button
        type="button"
        className="attach-scrim"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        className={`attach-menu${atPointer ? " attach-menu-pointer" : ""}`}
        role="dialog"
        aria-label={`${KIND_LABEL[a.kind]} „${a.label}“`}
        style={
          atPointer
            ? {
                left: Math.min(state.x ?? 0, window.innerWidth - 300),
                top: Math.min(state.y ?? 0, window.innerHeight - 160),
              }
            : undefined
        }
      >
        <p className="attach-menu-head">
          <span className="label">{KIND_LABEL[a.kind]}</span>
          <span className="attach-menu-title">{a.label}</span>
          {a.detail ? <span className="meta">{a.detail}</span> : null}
        </p>
        <button
          ref={firstRef}
          type="button"
          className="btn btn2 attach-menu-btn"
          onClick={() => onDiscuss(a)}
        >
          {a.kind === "tag" ? `Termin mit ${name} planen` : `Mit ${name} besprechen`}
        </button>
        <button type="button" className="btn btn2 attach-menu-btn" onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </>
  );
}
