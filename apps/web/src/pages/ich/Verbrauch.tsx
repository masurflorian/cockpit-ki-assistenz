import { api, useApi } from "../../api";

const usd = (n: number) =>
  `${n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const num = (n: number) => n.toLocaleString("de-DE");

/** Ich › Verbrauch & Kosten: Modell laut Protokoll, Guthaben laut OpenRouter, Websuche (Brave) */
export function Verbrauch() {
  const usage = useApi(api.verbrauch).data;
  const or = useApi(() => api.openrouter()).data;
  const sys = useApi(api.system).data;
  const rows = usage
    ? ([
        ["Heute", usage.today],
        ["Dieser Monat", usage.month],
        ["Gesamt", usage.total],
      ] as const)
    : [];
  return (
    <>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        {rows.map(([label, b]) => (
          <div className="kv" key={label}>
            <span className="grow">
              {label}
              <span className="meta" style={{ display: "block" }}>
                {num(b.requests)} Anfragen · {num(b.inputTokens + b.outputTokens)} Tokens
                {b.costMissing ? ` · ${b.costMissing} ohne Kosten` : ""}
              </span>
            </span>
            <strong>{usd(b.costUsd)}</strong>
          </div>
        ))}
      </div>
      <p className="cap">Guthaben (OpenRouter)</p>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        {or?.available && or.account ? (
          <div className="kv">
            <span className="grow">
              Verbleibend
              {or.warn ? (
                <span className="meta warn" style={{ display: "block" }}>
                  Unter {usd(or.warnBelowUsd)}
                </span>
              ) : null}
            </span>
            <strong>{usd(or.account.remaining)}</strong>
          </div>
        ) : (
          <p className="meta">{or?.error ?? "Nicht abrufbar."}</p>
        )}
      </div>
      <p className="cap">Websuche (Brave)</p>
      <div className="card glass" style={{ padding: "4px 16px" }}>
        {sys?.websearch && sys.websearchUsage ? (
          <div className="kv">
            <span>Anfragen diesen Monat</span>
            <strong>
              {sys.websearchUsage.used} / {sys.websearchUsage.limit}
            </strong>
          </div>
        ) : (
          <p className="meta">Nicht eingerichtet (Schlüssel in der .env auf dem Server).</p>
        )}
      </div>
    </>
  );
}
