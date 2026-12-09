import { useState } from "react";
import { api, bumpData, useApi } from "../../api";
import { useAssistantName, useToast } from "../../context";

const dmy = (iso: string) =>
  new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Ich › Teilen: Schlüssel für den Kurzbefehl „An Frieda“ und Schritt-für-Schritt-Anleitung */
export function Teilen() {
  const name = useAssistantName();
  const toast = useToast();
  const status = useApi(api.teilenStatus);
  const [token, setToken] = useState<string | null>(null);
  const address = `${window.location.origin}/api/teilen`;

  const create = async () => {
    if (
      status.data?.configured &&
      !window.confirm("Neuer Schlüssel? Der alte Kurzbefehl funktioniert dann nicht mehr.")
    )
      return;
    try {
      const r = await api.teilenSchluessel();
      setToken(r.token);
      bumpData();
      await status.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const revoke = async () => {
    if (!window.confirm("Schlüssel löschen? Teilen geht dann nicht mehr.")) return;
    await api.teilenSchluesselLoeschen();
    setToken(null);
    await status.refresh();
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} kopiert`);
    } catch {
      toast("Kopieren ging nicht, bitte von Hand markieren");
    }
  };

  return (
    <>
      <p className="meta" style={{ margin: 0 }}>
        Über einen Kurzbefehl erscheint „An {name}“ im Teilen-Menü des iPhones. Links, Texte, Fotos,
        PDFs und Sprachnachrichten (werden lokal abgeschrieben) kommen dann hier an; beim nächsten
        Öffnen hängen sie am Chat.
      </p>

      <p className="cap">Schlüssel</p>
      <div
        className="card glass"
        style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}
      >
        {token ? (
          <>
            <span className="meta">
              Nur jetzt sichtbar. Kopieren und in den Kurzbefehl einsetzen:
            </span>
            <code style={{ overflowWrap: "anywhere", userSelect: "all" }}>{token}</code>
            <button className="btn" type="button" onClick={() => void copy(token, "Schlüssel")}>
              Schlüssel kopieren
            </button>
          </>
        ) : status.data?.configured ? (
          <span>Eingerichtet am {status.data.createdAt ? dmy(status.data.createdAt) : "?"}</span>
        ) : (
          <span className="meta">Noch kein Schlüssel. Ohne Schlüssel nimmt Cockpit nichts an.</span>
        )}
        <div className="btnrow">
          <button
            className="btn btn2"
            type="button"
            style={{ flex: 1 }}
            onClick={() => void create()}
          >
            {status.data?.configured ? "Neuer Schlüssel" : "Schlüssel erzeugen"}
          </button>
          {status.data?.configured ? (
            <button
              className="btn btn3"
              type="button"
              style={{ flex: 1 }}
              onClick={() => void revoke()}
            >
              Löschen
            </button>
          ) : null}
        </div>
      </div>

      <p className="cap">Kurzbefehl einrichten (einmal)</p>
      <ol
        className="card glass"
        style={{
          margin: 0,
          padding: "16px 16px 16px 36px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <li>
          App „Kurzbefehle“ öffnen, „+“, dann „Bearbeiten“ (nicht den KI-Assistenten). Oben auf den
          Namen tippen: „Umbenennen“ in „An {name}“, dann „Informationen“: „Im Share-Sheet anzeigen“
          einschalten.
        </li>
        <li>
          Aktion „Inhalte von URL abrufen“ hinzufügen. URL:
          <code style={{ display: "block", overflowWrap: "anywhere", margin: "6px 0" }}>
            {address}
          </code>
          <button className="btn btn2" type="button" onClick={() => void copy(address, "Adresse")}>
            Adresse kopieren
          </button>
        </li>
        <li>
          Pfeil an der Aktion antippen: Methode <strong>POST</strong>. Header: Schlüssel
          „Authorization“, Wert „Bearer “ und dahinter dein Schlüssel (Leerzeichen nach Bearer).
        </li>
        <li>
          Haupttext: <strong>Formular</strong>, neues Feld vom Typ „Datei“, Schlüssel „inhalt“.
          Lange auf „Auswählen“ drücken und „Kurzbefehleingabe“ wählen. Fertig; Tailscale muss am
          iPhone an sein.
        </li>
        <li>
          Nutzen: In Safari, Chrome, Fotos, Dateien oder WhatsApp auf Teilen tippen und „An {name}“
          wählen. WhatsApp-Sprachnachricht: lange drücken, „Weiterleiten“, dann das Teilen-Symbol
          unten rechts.
        </li>
      </ol>
    </>
  );
}
