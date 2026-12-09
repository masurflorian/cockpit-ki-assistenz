import { api, useApi } from "../../api";

const gb = (n: number | null) =>
  n === null ? "–" : `${(n / 1e9).toLocaleString("de-DE", { maximumFractionDigits: 1 })} GB`;
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("de-DE", {
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "–";

/** Ich › System: Zustand des Servers, nur lesen */
export function System() {
  const s = useApi(api.system).data;
  if (!s) return null;
  const rows: [string, string][] = [
    ...(s.preview
      ? ([["Modus", "Vorschau (Kopie der Daten, ohne Pushes und Google)"]] as [string, string][])
      : []),
    ["Version", s.version],
    ["Läuft seit", when(s.restartedAt)],
    ["Letztes Backup", when(s.backupAt)],
    ["Speicher", `${gb(s.diskUsed)} von ${gb(s.diskTotal)}`],
    ["Google", s.google ? "verbunden" : "nicht verbunden"],
    ["Websuche", s.websearch ? "eingerichtet" : "nicht eingerichtet"],
  ];
  return (
    <>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        {rows.map(([k, v]) => (
          <div className="kv" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <p className="meta" style={{ margin: 0 }}>
        Das Backup läuft nachts um 03:30 auf dem Server (verschlüsselt, lokal).
      </p>
    </>
  );
}
