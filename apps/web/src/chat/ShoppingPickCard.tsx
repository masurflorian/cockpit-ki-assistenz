import { useState } from "react";
import { ChatCard } from "./ChatCard";
import { useProposal } from "./useProposal";

export interface ShoppingPickData {
  proposalId: string;
  recipeName: string;
  portionen: number | null;
  grundPortionen: number | null;
  factor: number;
  items: {
    name: string;
    quantity: string | null;
    original: string;
    selected: boolean;
    onList: string | null;
  }[];
  hinweise: string[];
}

/** Karte „Einkauf aus Rezept“: Abhakliste, was gekauft werden muss. Erst der Klick legt auf die Einkaufsliste. */
export function ShoppingPickCard({ data }: { data: ShoppingPickData }) {
  const p = useProposal(data.proposalId);
  const [chosen, setChosen] = useState<boolean[]>(() => data.items.map((i) => i.selected));
  const picked = chosen.flatMap((c, i) => (c ? [i] : []));
  const toggle = (i: number) => setChosen((c) => c.map((v, k) => (k === i ? !v : v)));
  const result = p.result as { added?: number; merged?: number } | null;
  const portions = data.portionen ? ` für ${data.portionen} Portionen` : "";

  return (
    <ChatCard
      label="EINKAUF"
      tone="accent"
      state={p.state}
      ariaLabel={`Vorschlag: Einkauf für ${data.recipeName}`}
      onRetry={() => void p.accept({ selected: picked })}
      doneText={
        <>
          <span className="widget-mark">Auf der Liste</span>{" "}
          {(result?.added ?? 0) + (result?.merged ?? 0)} Zutaten für „{data.recipeName}“
        </>
      }
      buttons={[
        {
          label: `AUF DIE LISTE (${picked.length})`,
          kind: "primary",
          onClick: () => void p.accept({ selected: picked }),
        },
        { label: "NICHT", kind: "plain", onClick: () => void p.decline() },
      ]}
    >
      <h3 className="card-chat-name">{data.recipeName}</h3>
      <p className="card-chat-sentence">
        Was muss gekauft werden{portions}? Hake ab, was noch da ist.
      </p>
      <ul className="card-chat-rows">
        {data.items.map((it, i) => (
          <li key={`${it.original}|${it.quantity}`}>
            <label>
              <input type="checkbox" checked={chosen[i] ?? false} onChange={() => toggle(i)} />{" "}
              {it.quantity ? `${it.quantity} ` : ""}
              {it.name}
              {it.onList ? ` (steht schon auf der Liste: ${it.onList})` : ""}
            </label>
          </li>
        ))}
      </ul>
      {data.hinweise.map((h) => (
        <p key={h} className="card-chat-sentence">
          {h}
        </p>
      ))}
    </ChatCard>
  );
}
