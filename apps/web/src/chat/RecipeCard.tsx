import { ChatCard } from "./ChatCard";
import { useProposal } from "./useProposal";

export interface RecipeCardData {
  proposalId: string;
  title: string;
  portionen: number | null;
  zeitMin: number | null;
  zutatenCount: number;
  schritteCount: number;
  vegan: string[];
  truncated: string[];
  ohneMenge: number;
  sourceHost: string | null;
  duplicate: boolean;
}

const minutes = (m: number) =>
  m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} Min.` : ""}` : `${m} Min.`;

/** Karte „Rezept speichern“: Vorschau, Hinweise (vegan, gekürzt, schon vorhanden), erst der Klick speichert. */
export function RecipeCard({ data }: { data: RecipeCardData }) {
  const p = useProposal(data.proposalId);
  const facts = [
    data.portionen ? `${data.portionen} Portionen` : null,
    data.zeitMin ? minutes(data.zeitMin) : null,
    `${data.zutatenCount} Zutaten`,
    `${data.schritteCount} Schritte`,
    data.sourceHost ? `von ${data.sourceHost}` : null,
  ].filter(Boolean);
  return (
    <ChatCard
      label="REZEPT"
      tone="accent"
      state={p.state}
      ariaLabel={`Vorschlag: Rezept ${data.title} speichern`}
      onRetry={() => void p.accept()}
      doneText={
        <>
          <span className="widget-mark">Gemerkt</span> „{data.title}“ steht im Kochbuch
        </>
      }
      buttons={[
        {
          label: "INS KOCHBUCH",
          kind: "primary",
          onClick: () => void p.accept(),
        },
        { label: "NICHT", kind: "plain", onClick: () => void p.decline() },
      ]}
    >
      <h3 className="card-chat-name">{data.title}</h3>
      <p className="card-chat-sentence">{facts.join(" · ")}</p>
      {(data.vegan ?? []).length > 0 ? (
        <p className="card-chat-sentence">
          Enthält vermutlich nicht Veganes: {(data.vegan ?? []).join(", ")}.
        </p>
      ) : null}
      {data.duplicate ? (
        <p className="card-chat-sentence">Ein Rezept mit diesem Namen gibt es schon.</p>
      ) : null}
      {(data.truncated ?? []).length > 0 ? (
        <p className="card-chat-sentence">
          Zu lang fürs Feld, gekürzt ({(data.truncated ?? []).join(", ")}). Das Original steht an
          der Quelle.
        </p>
      ) : null}
      {data.ohneMenge > 0 ? (
        <p className="card-chat-sentence">
          {data.ohneMenge} {data.ohneMenge === 1 ? "Zutat hat" : "Zutaten haben"} keine Menge und
          werden beim Umrechnen nicht verändert.
        </p>
      ) : null}
    </ChatCard>
  );
}
