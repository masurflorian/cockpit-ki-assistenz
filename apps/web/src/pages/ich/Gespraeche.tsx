import { useState } from "react";
import { api, useApi } from "../../api";

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "2-digit" });

/** Ich › Frühere Gespräche: Verlauf, nur lesen */
export function Gespraeche() {
  const list = useApi(api.fruehereGespraeche).data ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const detail = useApi(
    () => (open ? api.fruehereGespraech(open) : Promise.resolve(null)),
    [open],
  ).data;
  if (list.length === 0)
    return (
      <p className="meta" style={{ margin: 0 }}>
        Noch keine früheren Gespräche. Ein Gespräch landet hier, wenn du im Chat „Neu“ tippst.
      </p>
    );
  return (
    <div className="card glass">
      {list.map((g) => (
        <div key={g.id}>
          <button
            className="row"
            type="button"
            onClick={() => setOpen(open === g.id ? null : g.id)}
            style={{ width: "100%", textAlign: "left" }}
          >
            <span className="grow">
              <span className="ell">{g.preview || "Gespräch"}</span>
              <span className="meta">
                {when(g.archivedAt)} · {g.messages} Nachrichten
              </span>
            </span>
          </button>
          {open === g.id && detail ? (
            <div
              style={{ padding: "0 16px 12px", display: "flex", flexDirection: "column", gap: 6 }}
            >
              {detail.messages.map((m) => (
                <p key={m.id} className="meta" style={{ margin: 0 }}>
                  <strong>{m.role === "user" ? "Du" : "Assistentin"}:</strong>{" "}
                  {m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
