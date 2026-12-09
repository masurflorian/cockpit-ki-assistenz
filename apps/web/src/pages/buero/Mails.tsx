import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { Icon } from "../../icons";
import { CleanupSheet } from "./CleanupSheet";
import { MailDigestCard } from "./MailDigestCard";
import { MailProposalCard } from "./MailProposalCard";
import { accColor, mailWhen, senderName } from "./mailText";

/** Büro › Mails: Filter je Postfach und Mailverlauf (Kurzfassungen folgen in Etappe 8b) */
export function Mails() {
  const attach = useAttachProps();
  const accounts = useApi(api.postfaecher);
  const list = useApi(() => api.mails(), []);
  const proposals = useApi(api.mailVorschlaege);
  const [pick, setPick] = useState("alle");
  const [cleaning, setCleaning] = useState(false);

  // Beim Öffnen neue Mails holen (der Server macht das höchstens einmal pro Minute)
  useEffect(() => {
    api
      .mailsAbrufen()
      .then((r) => {
        if (r.neu > 0) bumpData();
      })
      .catch(() => undefined);
  }, []);

  const accs = accounts.data ?? [];
  const byId = new Map(accs.map((a) => [a.id, a]));
  const mails = (list.data ?? []).filter((m) => pick === "alle" || m.accountId === pick);
  const unread = (id: string) =>
    (list.data ?? []).filter(
      (m) =>
        !m.read && (id === "alle" ? byId.get(m.accountId)?.include !== false : m.accountId === id),
    ).length;

  if (accounts.data && accs.length === 0)
    return (
      <div className="empty glass" style={{ borderRadius: 24 }}>
        <Icon name="mail" />
        <strong style={{ color: "var(--ink)", fontSize: "calc(17px * var(--text-scale))" }}>
          Kein Postfach verbunden
        </strong>
        Verbinde Google unter Ich › Google, dann erscheinen hier deine Mails.
        <Link className="btn btn2" href="/ich/google">
          Google verbinden
        </Link>
      </div>
    );

  const chips = [{ id: "alle", name: "Alle", color: "" }, ...accs];
  const gmail = accs.find((a) => a.kind === "gmail");
  const failed = accs.find((a) => a.lastError);
  return (
    <>
      <div className="fchips">
        {chips.map((a) => {
          const n = unread(a.id);
          return (
            <button
              key={a.id}
              className={`fchip${pick === a.id ? " on" : ""}`}
              type="button"
              aria-pressed={pick === a.id}
              onClick={() => setPick(a.id)}
              style={{ display: "flex", alignItems: "center", gap: 8 }}
            >
              {a.color ? <span className="accdot" style={{ background: accColor(a) }} /> : null}
              {a.name}
              {n ? ` · ${n}` : ""}
            </button>
          );
        })}
      </div>
      {failed ? (
        <p className="note warnbox" role="alert">
          {failed.name}: Abruf hat nicht geklappt ({failed.lastError}).
        </p>
      ) : null}
      <MailDigestCard />
      {proposals.data && proposals.data.length > 0 ? (
        <>
          <p className="cap">Vorschläge aus Mails</p>
          {proposals.data.slice(0, 4).map((p) => (
            <MailProposalCard
              key={p.id}
              proposal={p}
              from={`${senderName(p.from)} · ${p.subject}`}
            />
          ))}
        </>
      ) : null}
      <p className="cap">Mailverlauf</p>
      {mails.length === 0 ? (
        <p className="meta" style={{ margin: 0 }}>
          {list.data ? "Keine Mails der letzten Tage." : "Lädt …"}
        </p>
      ) : (
        <div className="card glass">
          {mails.map((m) => {
            const acc = byId.get(m.accountId);
            return (
              <Link
                key={m.id}
                className="row"
                href={`/mail/${m.id}`}
                {...attach({
                  kind: "mail",
                  label: `${acc?.name ?? "Mail"} · ${mailWhen(m.date)}`,
                  ref: m.externalId,
                })}
              >
                <span
                  className="rowic"
                  style={{
                    color: accColor(acc),
                    background: `color-mix(in srgb, ${accColor(acc)} 15%, transparent)`,
                  }}
                >
                  <Icon name="mail" />
                </span>
                <span className="grow">
                  <span className="ell" style={{ fontWeight: m.read ? 500 : 800 }}>
                    {senderName(m.from)}
                  </span>
                  <span className="meta ell">
                    {mailWhen(m.date)} · {m.summary ?? m.subject}
                  </span>
                </span>
                {m.read ? null : <span className="unread" role="img" aria-label="ungelesen" />}
                {m.important ? (
                  <span className="meta warn" style={{ flex: "none" }}>
                    Wichtig
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      )}
      {gmail?.connected ? (
        <button className="btn btn2" type="button" onClick={() => setCleaning(true)}>
          Postfach aufräumen
        </button>
      ) : null}
      {cleaning && gmail ? (
        <CleanupSheet account={gmail} onClose={() => setCleaning(false)} />
      ) : null}
      <p className="meta" style={{ margin: 0, textAlign: "center" }}>
        Kurzfassungen und Vorschläge macht Mistral aus der Mail (fremder Text). Daten rechnet
        Cockpit selbst aus der zitierten Textstelle, eingetragen wird nur auf dein Ja. Werbung und
        Soziales bleiben draußen.
      </p>
    </>
  );
}
