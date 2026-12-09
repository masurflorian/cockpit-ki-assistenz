import type { MailDetail } from "@cockpit/shared";
import { useContext, useEffect, useState } from "react";
import { useParams } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { type Attachment, attachmentLine } from "../../attach";
import { ChatActionsContext, useAssistantName, usePageDetail } from "../../context";
import { TopBar } from "../../shell/Shell";
import { MailProposalCard } from "./MailProposalCard";
import { accColor, mailWhen, senderName } from "./mailText";

/** Kurzfassung und Einstufung durch Mistral: fremder Text, als solcher gekennzeichnet */
function Summary({ m }: { m: MailDetail }) {
  const name = useAssistantName();
  if (m.aiState === "aus")
    return (
      <p className="meta" style={{ margin: "0 0 8px" }}>
        Keine Kurzfassung: {name} liest in diesem Postfach nicht mit.
      </p>
    );
  return (
    <section className="note glass mailsum" aria-label="Kurzfassung">
      <div className="mailsumhead">
        <span className="meta capsmall">Kurzfassung</span>
        {m.important ? <span className="impbadge">Wichtig</span> : null}
        <span className="meta ml-auto" style={{ fontSize: "calc(12px * var(--text-scale))" }}>
          Mistral · fremder Text
        </span>
      </div>
      {m.aiState === "fertig" ? (
        <>
          {m.summary ? (
            <p className="body" style={{ margin: 0 }}>
              {m.summary}
            </p>
          ) : null}
          {m.reason ? (
            <span className="meta" style={{ fontSize: "calc(13px * var(--text-scale))" }}>
              {m.importantBy === "liste"
                ? m.reason
                : `${m.important ? "Wichtig" : "Nicht wichtig"}, weil: ${m.reason}`}
            </span>
          ) : null}
        </>
      ) : (
        <p className="meta" style={{ margin: 0 }}>
          {m.aiState === "fehler" ? "Hat nicht geklappt." : "Folgt beim nächsten Abruf."}
        </p>
      )}
    </section>
  );
}

/** Mail ansehen: Kopf, Original (frisch aus dem Postfach), Antwort entwerfen, Besprechen */
export function Mail() {
  const { id = "" } = useParams<{ id: string }>();
  const name = useAssistantName();
  const { ask, discuss } = useContext(ChatActionsContext);
  const accounts = useApi(api.postfaecher);
  // Text kommt frisch aus dem Postfach, daher nicht bei jedem bumpData neu laden
  const [m, setM] = useState<MailDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setM(null);
    setError(null);
    api
      .mail(id)
      .then((d) => {
        if (!live) return;
        setM(d);
        bumpData(); // jetzt gelesen: Zähler und Liste neu laden
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : "Fehler");
      });
    return () => {
      live = false;
    };
  }, [id]);
  usePageDetail(m ? "eine Mail" : undefined);

  if (error)
    return (
      <>
        <TopBar title="Mail" back={() => history.back()} />
        <p className="note warnbox" role="alert">
          {error}
        </p>
      </>
    );
  if (!m) return <TopBar title="Mail" back={() => history.back()} />;

  const acc = accounts.data?.find((a) => a.id === m.accountId);
  // Im Bezug stehen nur Postfach und Zeit, nie Text aus der Mail (fremder Text)
  const ref: Attachment = {
    kind: "mail",
    label: `${acc?.name ?? "Mail"} · ${mailWhen(m.date)}`,
    ref: m.externalId,
  };
  const paragraphs = m.text.split(/\n{2,}/).filter((p) => p.trim());

  return (
    <>
      <TopBar title="Mail" back={() => history.back()} />
      <div>
        <span className="meta">
          {senderName(m.from)} · {mailWhen(m.date)}
        </span>
        {acc ? (
          <span className="meta mailacc">
            <span className="accdot" style={{ background: accColor(acc) }} />
            {acc.name}
          </span>
        ) : null}
        <h2 className="mailsubj">{m.subject}</h2>
      </div>
      <div className="card glass" style={{ padding: 16 }}>
        <Summary m={m} />
        {m.proposals.map((p) => (
          <MailProposalCard key={p.id} proposal={p} />
        ))}
        <p className="cap" style={{ marginTop: 4 }}>
          Original
        </p>
        {paragraphs.length === 0 ? <p className="meta">Diese Mail hat keinen Text.</p> : null}
        {paragraphs.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Absätze haben eine feste Reihenfolge und keine eigene ID
          <p key={i} className="body mailp">
            {p}
          </p>
        ))}
        {m.truncated ? <p className="meta">Gekürzt. Den Rest zeigt Gmail.</p> : null}
        {m.attachments.length > 0 ? (
          <p className="meta" style={{ margin: 0 }}>
            Anhänge: {m.attachments.join(", ")}
          </p>
        ) : null}
      </div>
      <div className="btns">
        <button
          className="btn"
          type="button"
          onClick={() =>
            ask(`${attachmentLine(ref)}\nEntwirf bitte eine kurze Antwort auf diese Mail.`)
          }
        >
          Antwort entwerfen lassen
        </button>
        <button className="btn btn2" type="button" onClick={() => discuss?.(ref)}>
          Mit {name} besprechen
        </button>
      </div>
      <p className="meta" style={{ margin: 0, textAlign: "center" }}>
        Mails sind fremder Text: Aktionen danach fragt {name} immer nach.
      </p>
    </>
  );
}
