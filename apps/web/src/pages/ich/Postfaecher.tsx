import type { MailAccess, MailAccount } from "@cockpit/shared";
import { useState } from "react";
import { Link } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { useAssistantName, useToast } from "../../context";
import { accColor, mailWhen } from "../buero/mailText";

const ACCESS: [MailAccess, string][] = [
  ["lesen", "Lesen & Entwürfe"],
  ["kopf", "Nur Absender"],
  ["nichts", "Nichts"],
];

function sub(a: MailAccount) {
  if (!a.connected) return "nicht verbunden";
  const where = a.address ? `${a.address} · ` : "";
  if (a.lastError) return `${where}Abruf gestört`;
  return `${where}${a.lastFetchAt ? `abgerufen ${mailWhen(a.lastFetchAt)}` : "noch nicht abgerufen"}`;
}

/** Ich › Postfächer: einbeziehen und was die Assistentin je Postfach darf */
export function Postfaecher() {
  const name = useAssistantName();
  const toast = useToast();
  const accounts = useApi(api.postfaecher);
  const senders = useApi(api.absender);
  const [busy, setBusy] = useState(false);

  const change = async (a: MailAccount, patch: { include?: boolean; access?: MailAccess }) => {
    try {
      await api.postfachAendern(a.id, patch);
      bumpData();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Nicht gespeichert");
    }
  };
  const fetchNow = async () => {
    setBusy(true);
    try {
      const { neu } = await api.mailsAbrufen(true);
      bumpData();
      toast(neu === 1 ? "1 neue Mail" : neu ? `${neu} neue Mails` : "Nichts Neues");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Abruf hat nicht geklappt");
    } finally {
      setBusy(false);
    }
  };

  const list = accounts.data ?? [];
  return (
    <>
      {accounts.data && list.length === 0 ? (
        <p className="meta" style={{ margin: 0 }}>
          Noch kein Postfach. Gmail kommt dazu, sobald Google verbunden ist.
        </p>
      ) : null}
      {list.map((a) => (
        <div key={a.id} className="card glass" style={{ padding: "8px 16px 14px" }}>
          <div className="row static">
            <span className="accdot big" style={{ background: accColor(a) }} />
            <span className="grow">
              <span className="ell" style={{ fontWeight: 700 }}>
                {a.name}
              </span>
              <span className="meta ell">{sub(a)}</span>
            </span>
          </div>
          {a.lastError ? <p className="meta warn">{a.lastError}</p> : null}
          <div className="row static">
            <span className="grow">In Zusammenfassung, Zählern und Fristen</span>
            <button
              className={`sw${a.include ? " on" : ""}`}
              type="button"
              role="switch"
              aria-checked={a.include}
              aria-label={`${a.name} einbeziehen`}
              onClick={() => void change(a, { include: !a.include })}
            >
              <span className="swt" />
            </button>
          </div>
          <span className="meta" style={{ display: "block", margin: "8px 0 6px" }}>
            Was {name} hier darf
          </span>
          <div className="seg3">
            {ACCESS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`s3${a.access === value ? " on" : ""}`}
                aria-pressed={a.access === value}
                style={{ fontSize: "calc(13px * var(--text-scale))" }}
                onClick={() => void change(a, { access: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {list.some((a) => a.connected) ? (
        <button className="btn btn2" type="button" disabled={busy} onClick={() => void fetchNow()}>
          {busy ? "Ruft ab …" : "Jetzt abrufen"}
        </button>
      ) : (
        <Link className="btn btn2" href="/ich/google">
          Google verbinden
        </Link>
      )}
      <p className="cap">Absender-Liste</p>
      {senders.data && senders.data.length > 0 ? (
        <div className="card glass">
          {senders.data.map((r) => (
            <div key={r.id} className="row static">
              <span className="grow ell">{r.pattern}</span>
              <span className={`meta${r.verdict === "immer" ? " warn" : ""}`}>
                {r.verdict === "immer" ? "immer wichtig" : "nie wichtig"}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <p className="meta" style={{ margin: 0 }}>
        Gilt vor der Einstufung durch Mistral. Ändern über {name}, z. B. „Mails von beispiel.de sind
        nie wichtig“.
      </p>
      <p className="meta" style={{ margin: 0 }}>
        Kurzfassung und Einstufung macht Mistral (ohne Speicherung beim Anbieter): bei „Lesen &
        Entwürfe“ Absender, Betreff und höchstens 3000 Zeichen Text ohne Signatur und Verlauf, IBAN,
        Nummern, Adressen und Telefonnummern geschwärzt; bei „Nur Absender“ nur Absender und
        Betreff; bei „Nichts“ gar nichts. Wichtige neue Mails kommen als Benachrichtigung.
      </p>
      <p className="meta" style={{ margin: 0 }}>
        Abgerufen wird alle 15 Minuten, nur der Posteingang ohne Werbung und Soziales. Mails mit dem
        Gmail-Label „Cockpit-privat“ kommen nie an. Proton folgt später. {name} sendet nie selbst,
        Entwürfe landen im Postfach der jeweiligen Mail.
      </p>
    </>
  );
}
