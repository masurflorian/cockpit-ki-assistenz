import { useEffect, useRef, useState } from "react";
import { ChatCard } from "./ChatCard";
import { useChatSend } from "./ChatSend";
import { useProposal } from "./useProposal";

export interface ResearchCardData {
  proposalId: string;
  auftrag: string;
  art: "suche" | "seite";
  url: string | null;
  foreignText: boolean;
}

interface ResearchResultView {
  zusammenfassung: string;
  quellen: { titel: string; url: string }[];
  produkte?: { name: string; preis?: number; waehrung?: string; haendler?: string; url: string }[];
  rezept?: {
    titel: string;
    zutaten: string[];
    schritte: string[];
    portionen?: number;
    gesamtMin?: number;
    url: string;
  };
  abgerufenAm: string;
  hinweise?: string[];
}

type ResearchState =
  | { status: "running" }
  | { status: "done"; result: ResearchResultView }
  | { status: "error"; error: string };

/** Nur echte Web-Adressen werden zu Links (nie javascript: o. Ä.); kein Vorschaubild, kein Nachladen. */
function SafeLink({ url, children }: { url: string; children: React.ReactNode }) {
  if (!/^https?:\/\//i.test(url)) return <>{children}</>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const price = (p: { preis?: number; waehrung?: string }) =>
  p.preis === undefined
    ? ""
    : `${p.preis.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${p.waehrung === "EUR" || !p.waehrung ? "€" : p.waehrung}`;

/** Karte „Recherche“: der Auftrag steht wörtlich da; erst RECHERCHIEREN startet etwas. */
export function ResearchCard({ data }: { data: ResearchCardData }) {
  const p = useProposal(data.proposalId);
  const send = useChatSend();
  const state = (p.result as ResearchState | null) ?? null;
  const running = p.proposal?.status === "accepted" && (!state || state.status === "running");

  // Ergebnis automatisch an die Assistentin geben: nur auf dem Gerät, das geklickt hat, und nur einmal
  const clicked = useRef(false);
  const sentOnce = useRef(false);
  const [needsManual, setNeedsManual] = useState(false);
  const refresh = p.refresh;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [running, refresh]);
  const finished = state && state.status !== "running";
  useEffect(() => {
    if (!finished || !clicked.current || sentOnce.current || !send) return;
    sentOnce.current = true;
    if (!send(`[Recherche fertig: ${data.proposalId}]`)) setNeedsManual(true);
  }, [finished, send, data.proposalId]);

  const cardState = running ? "busy" : p.state;
  const result = state?.status === "done" ? state.result : null;

  return (
    <ChatCard
      label="RECHERCHE"
      tone="accent"
      state={cardState}
      ariaLabel="Vorschlag: Recherche im Internet"
      onRetry={() => void p.accept()}
      doneText={
        state?.status === "error" ? (
          <>Nicht geklappt: {state.error}</>
        ) : result ? (
          <>Fertig · Stand {result.abgerufenAm}</>
        ) : (
          <>Fertig</>
        )
      }
      buttons={
        running
          ? [{ label: "SUCHT …", kind: "plain", onClick: () => {} }]
          : [
              {
                label: "RECHERCHIEREN",
                kind: "primary",
                onClick: () => {
                  clicked.current = true;
                  void p.accept();
                },
              },
              { label: "LASSEN", kind: "plain", onClick: () => void p.decline() },
            ]
      }
    >
      {data.foreignText ? (
        <p className="card-chat-sentence">
          Im Gespräch steht fremder Text (Mail, Dokument oder Internet). Prüf den Auftrag genau.
        </p>
      ) : null}
      <p className="card-chat-sentence">
        {data.art === "seite" ? "Seite lesen" : "Im Internet suchen"}: „{data.auftrag}“
        {data.url ? (
          <>
            {" "}
            <SafeLink url={data.url}>{host(data.url) || data.url}</SafeLink>
          </>
        ) : null}
      </p>
      {p.proposal?.status === "open" ? (
        <p className="card-chat-sentence">
          Der Auftrag geht an eine Suchmaschine, ohne Namen und persönliche Daten.
        </p>
      ) : null}
      {result ? (
        <div className="card-chat-result">
          <p className="card-chat-sentence">{result.zusammenfassung}</p>
          {result.rezept ? (
            <p className="card-chat-sentence">
              Rezept „{result.rezept.titel}“: {result.rezept.zutaten.length} Zutaten,{" "}
              {result.rezept.schritte.length} Schritte
              {result.rezept.portionen ? `, ${result.rezept.portionen} Portionen` : ""}
              {result.rezept.gesamtMin ? `, ${result.rezept.gesamtMin} Min.` : ""}.
            </p>
          ) : null}
          {result.produkte?.length ? (
            <ul className="card-chat-rows">
              {result.produkte.map((x) => (
                <li key={x.url}>
                  <SafeLink url={x.url}>{x.name}</SafeLink>
                  {price(x) ? ` · ${price(x)}` : ""}
                  {x.haendler ? ` · ${x.haendler}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          {result.produkte?.length ? (
            <p className="card-chat-sentence">
              Preise Stand {result.abgerufenAm}, nicht verbindlich.
            </p>
          ) : null}
          {result.quellen.length ? (
            <ul className="card-chat-rows">
              {result.quellen.map((q) => (
                <li key={q.url}>
                  <SafeLink url={q.url}>{q.titel || host(q.url)}</SafeLink> · {host(q.url)}
                </li>
              ))}
            </ul>
          ) : null}
          {result.hinweise?.length ? (
            <p className="card-chat-sentence">Nicht lesbar: {result.hinweise.join(" · ")}</p>
          ) : null}
        </div>
      ) : null}
      {needsManual && finished && send ? (
        <button
          type="button"
          className="card-chat-more"
          onClick={() => {
            if (send(`[Recherche fertig: ${data.proposalId}]`)) setNeedsManual(false);
          }}
        >
          ERGEBNIS WEITERGEBEN
        </button>
      ) : null}
    </ChatCard>
  );
}
