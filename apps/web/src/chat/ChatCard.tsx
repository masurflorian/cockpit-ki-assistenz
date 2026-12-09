import type { ReactNode } from "react";

export type CardState = "open" | "busy" | "done" | "declined" | "error" | "offline";

export interface CardButton {
  label: string;
  kind: "primary" | "plain" | "warn";
  onClick: () => void;
}

/**
 * Rahmen für alle Karten im Chat (Vorschlag, Struktur, Archiv …): Label, Inhalt, Knöpfe. Die Zustände
 * beschäftigt, erledigt, verworfen, Fehler und offline sehen alle Karten gleich aus.
 */
export function ChatCard({
  label,
  tone,
  state,
  ariaLabel,
  children,
  buttons,
  doneText,
  onRetry,
}: {
  label: string;
  tone: "accent" | "alert";
  state: CardState;
  ariaLabel: string;
  children: ReactNode;
  buttons: CardButton[];
  /** Zeile nach dem Erledigen (z. B. „Feat angelegt · Rückgängig“) */
  doneText?: ReactNode;
  onRetry?: () => void;
}) {
  const locked = state === "busy" || state === "offline";
  const cls = { primary: "btn", plain: "btn btn2", warn: "btn btn3" } as const;
  return (
    <section
      className={`approve card-chat card-chat--${tone} card-chat--${state}`}
      aria-label={ariaLabel}
      aria-busy={state === "busy"}
    >
      <span className={`cap card-chat-label${tone === "alert" ? " warn" : ""}`}>
        {label}
        {state === "declined" ? " · verworfen" : ""}
      </span>
      {children}
      {state === "error" ? (
        <p className="warn" role="alert" style={{ margin: 0 }}>
          Hat nicht geklappt.{" "}
          {onRetry ? (
            <button type="button" className="undo" onClick={onRetry}>
              Erneut
            </button>
          ) : null}
        </p>
      ) : null}
      {state === "offline" ? (
        <p className="meta" style={{ margin: 0 }}>
          Offline. Die Karte wartet.
        </p>
      ) : null}
      {state === "done" ? (
        <p className="ok" role="status" style={{ margin: 0 }}>
          {doneText}
        </p>
      ) : null}
      {state === "open" || state === "busy" || state === "error" || state === "offline" ? (
        <div className="btnrow">
          {buttons.map((b) => (
            <button
              key={b.label}
              type="button"
              className={cls[b.kind]}
              disabled={locked}
              onClick={b.onClick}
            >
              {b.label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
