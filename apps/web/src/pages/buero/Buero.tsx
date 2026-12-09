import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { ChatActionsContext, useAssistantName } from "../../context";
import { Icon, Line } from "../../icons";
import { TopBar } from "../../shell/Shell";
import { Tabs, tabOf } from "../../shell/tabs";
import { Dokumente } from "./Dokumente";
import { Mails } from "./Mails";
import { Vertraege } from "./Vertraege";

function Later({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty glass" style={{ borderRadius: 24 }}>
      <Icon name="buero" />
      <strong style={{ color: "var(--ink)", fontSize: "calc(17px * var(--text-scale))" }}>
        {title}
      </strong>
      {text}
    </div>
  );
}

/** Thema Büro: Dokumente (Ablage), Mails, Verträge, Finanzen (später) */
export function Buero() {
  const [path] = useLocation();
  const name = useAssistantName();
  const { pickDocument } = useContext(ChatActionsContext);
  // Menü unter dem Plus-Knopf: Lage des Knopfs beim Öffnen
  const [addAt, setAddAt] = useState<{ top: number; right: number } | null>(null);
  const tab = tabOf(path, "buero");
  useEffect(() => {
    if (!addAt) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAddAt(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addAt]);

  const add = (kind: "scannen" | "dokument") => {
    setAddAt(null);
    pickDocument(kind, "ablage");
  };

  return (
    <>
      <TopBar
        title="Büro"
        action={
          tab === "dokumente" ? (
            <button
              className="mebtn"
              type="button"
              aria-label="Neues Dokument"
              aria-haspopup="menu"
              aria-expanded={addAt !== null}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setAddAt(addAt ? null : { top: r.bottom + 8, right: window.innerWidth - r.right });
              }}
            >
              <Line name="plus" />
            </button>
          ) : undefined
        }
      />
      <Tabs topic="buero" />
      {tab === "dokumente" ? <Dokumente /> : null}
      {tab === "vertraege" ? <Vertraege /> : null}
      {tab === "mails" ? <Mails /> : null}
      {tab === "finanzen" ? (
        <Later
          title="Finanzen kommen später"
          text={`Konto verbinden, Umsätze, wiederkehrende Zahlungen und Budgets. Geld bewegt ${name} nie.`}
        />
      ) : null}

      {addAt
        ? createPortal(
            <>
              <button
                className="scrim clear"
                type="button"
                tabIndex={-1}
                aria-label="Menü schließen"
                onClick={() => setAddAt(null)}
              />
              <div className="menu docadd" role="menu" aria-label="Neues Dokument" style={addAt}>
                <button className="mi" type="button" role="menuitem" onClick={() => add("scannen")}>
                  <Line name="scan" />
                  <span className="grow">Dokument scannen</span>
                </button>
                <button
                  className="mi"
                  type="button"
                  role="menuitem"
                  onClick={() => add("dokument")}
                >
                  <Line name="folderLine" />
                  <span className="grow">Datei auswählen</span>
                </button>
              </div>
            </>,
            document.getElementById("overlays") ?? document.body,
          )
        : null}
    </>
  );
}
