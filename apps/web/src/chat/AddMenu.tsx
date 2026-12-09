import { useContext, useEffect, useRef, useState } from "react";
import { ChatActionsContext, type PickKind } from "../context";
import { Line, type LineName } from "../icons";

type Item = { label: string; icon: LineName; kind?: PickKind; submenu?: boolean };

const MAIN: Item[] = [
  { label: "Datei", icon: "file", submenu: true },
  { label: "Foto aus Galerie", icon: "gallery", kind: "galerie" },
  { label: "Kamera", icon: "camera", kind: "kamera" },
];

const DOCUMENT: Item[] = [
  { label: "Datei auswählen", icon: "folderLine", kind: "dokument" },
  { label: "Dokument scannen", icon: "scan", kind: "scannen" },
];

/**
 * Auswahl hinter dem Plus: Datei (→ Datei auswählen oder Dokument scannen), Foto aus Galerie, Kamera.
 * Schließt bei Auswahl, Esc und Tipp daneben.
 */
export function AddMenu({ onClose, inChat = false }: { onClose: () => void; inChat?: boolean }) {
  const { pickDocument } = useContext(ChatActionsContext);
  const ref = useRef<HTMLDivElement>(null);
  const [level, setLevel] = useState<"main" | "document">("main");

  // Beim Wechsel der Ebene wandert der Fokus auf den ersten Eintrag
  // biome-ignore lint/correctness/useExhaustiveDependencies: läuft bewusst bei jedem Ebenenwechsel
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [level]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // Der Plus-Knopf schaltet selbst um (aria-haspopup), alles andere schließt
      if (!ref.current?.contains(target) && !target?.closest("[aria-haspopup=menu]")) onClose();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [onClose]);

  const items = level === "main" ? MAIN : DOCUMENT;
  return (
    <div ref={ref} className={`menu${inChat ? " inchat" : ""}`} role="menu" aria-label="Hinzufügen">
      {level === "document" ? (
        <button type="button" role="menuitem" className="mi" onClick={() => setLevel("main")}>
          <Line name="back" />
          <span className="grow">Zurück</span>
        </button>
      ) : null}
      {items.map((i) => (
        <button
          key={i.label}
          type="button"
          role="menuitem"
          className="mi"
          onClick={() => {
            if (i.submenu) {
              setLevel("document");
              return;
            }
            onClose();
            if (i.kind) pickDocument(i.kind);
          }}
        >
          <Line name={i.icon} />
          <span className="grow">{i.label}</span>
          {i.submenu ? <Line name="chevron" className="chev" /> : null}
        </button>
      ))}
    </div>
  );
}
