import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useSheetDrag } from "../gestures";

/**
 * Bottom-Sheet (Prototyp `.bsheet`): Auswahl und Formulare. Griff und Abdunkeln schließen, nach unten wischen
 * ebenso, Esc auch. Der Fuß bleibt stehen, der Inhalt scrollt.
 */
export function BottomSheet({
  title,
  sub,
  onClose,
  children,
  foot,
}: {
  title: string;
  sub?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useSheetDrag(ref, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("button, input")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Über Chat-Leiste und Dock: eigene Ebene am Ende der App (der Inhaltsbereich bildet eine eigene Ebene)
  return createPortal(
    <>
      <button
        className="scrim"
        type="button"
        tabIndex={-1}
        aria-label="Schließen"
        onClick={onClose}
      />
      <div className="bsheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <button className="grip" type="button" aria-label="Schließen" onClick={onClose} {...drag} />
        <div className="bshead">
          <strong style={{ fontSize: "calc(19px * var(--text-scale))", flex: 1 }}>{title}</strong>
          {sub ? <span className="meta">{sub}</span> : null}
        </div>
        <div className="bsbody" style={foot ? undefined : { paddingBottom: 30 }}>
          {children}
        </div>
        {foot ? <div className="bsfoot">{foot}</div> : null}
      </div>
    </>,
    document.getElementById("overlays") ?? document.body,
  );
}
