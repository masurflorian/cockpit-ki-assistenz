import type { MailDigest } from "@cockpit/shared";
import { useState } from "react";
import { api, useApi } from "../../api";
import { useToast } from "../../context";
import { accColor } from "./mailText";

function DigestRow({ d }: { d: MailDigest }) {
  return (
    <div className="digest">
      <div className="dhead">
        <span className="accdot" style={{ background: accColor(d) }} />
        <strong className="grow">{d.name}</strong>
        <span className="meta">
          {d.count} neu{d.important ? ` · ${d.important} wichtig` : ""}
        </span>
      </div>
      <p>{d.text ?? "Wird noch zusammengefasst …"}</p>
      {d.by === "modell" ? (
        <span className="meta">Von der KI aus den Mails geschrieben</span>
      ) : null}
    </div>
  );
}

/**
 * „Heute im Postfach“: je Postfach ein bis zwei Sätze. Bei „Lesen & Entwürfe“ stammt der Text von Mistral aus
 * Mails (fremder Text, kein Auftrag); sonst steht eine Zeile aus dem Code da.
 */
export function MailDigestCard() {
  const digest = useApi(api.mailsHeute);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const rows = (digest.data ?? []).filter((d) => d.text !== null || d.count > 0);
  if (rows.length === 0) return null;
  const rewrite = async () => {
    setBusy(true);
    try {
      await api.mailsHeuteNeu();
      digest.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="cap" style={{ display: "flex" }}>
        <span className="grow">Heute im Postfach</span>
        <button
          className="linkbtn"
          type="button"
          disabled={busy}
          onClick={() => void rewrite()}
          style={{ color: "var(--accent)", fontWeight: 700 }}
        >
          {busy ? "Schreibt …" : "Neu"}
        </button>
      </p>
      <div className="card glass">
        {rows.map((d) => (
          <DigestRow key={d.accountId} d={d} />
        ))}
      </div>
    </>
  );
}
