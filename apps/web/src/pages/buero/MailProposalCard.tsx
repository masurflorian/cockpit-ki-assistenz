import type { MailProposal } from "@cockpit/shared";
import { useState } from "react";
import { api, bumpData } from "../../api";
import { useToast } from "../../context";

const DONE: Record<MailProposal["kind"], string> = {
  frist: "Eingetragen: Todo und ganztägiger Termin",
  termin: "Termin eingetragen",
  todo: "Todo angelegt",
};

/** Vorschlag aus einer Mail mit Ja/Nein. Text und Datum stammen aus dem Code, das Zitat aus der Mail. */
export function MailProposalCard({
  proposal,
  from,
  onChange,
}: {
  proposal: MailProposal;
  /** Herkunft, wenn die Karte außerhalb der Mail steht */
  from?: string;
  onChange?: (p: MailProposal) => void;
}) {
  const toast = useToast();
  const [p, setP] = useState(proposal);
  const [busy, setBusy] = useState(false);
  const decide = async (yes: boolean) => {
    setBusy(true);
    try {
      const next = yes ? await api.mailVorschlagJa(p.id) : await api.mailVorschlagNein(p.id);
      setP(next);
      onChange?.(next);
      bumpData();
      toast(yes ? DONE[next.kind] : "Nichts eingetragen");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="approve mailprop">
      <span>{p.label}</span>
      {from ? <span className="meta ell">{from}</span> : null}
      {p.quote ? <span className="meta">aus der Mail: „{p.quote}“</span> : null}
      {p.status === "offen" ? (
        <div className="btnrow">
          <button className="btn" type="button" disabled={busy} onClick={() => void decide(true)}>
            {p.kind === "todo" ? "Ja, anlegen" : "Ja, eintragen"}
          </button>
          <button
            className="btn btn2"
            type="button"
            disabled={busy}
            onClick={() => void decide(false)}
          >
            Nein
          </button>
        </div>
      ) : p.status === "ja" ? (
        <span className="ok" style={{ fontWeight: 700 }}>
          {DONE[p.kind]}
        </span>
      ) : (
        <span className="meta">Abgelehnt, nichts passiert.</span>
      )}
    </div>
  );
}
