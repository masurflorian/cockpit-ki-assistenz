import { useState } from "react";
import { api, bumpData, type ShoppingPick } from "../../api";
import { useToast } from "../../context";
import { Line } from "../../icons";
import { BottomSheet } from "../../shell/BottomSheet";

/**
 * „Einkauf für die Woche“ bzw. „Zutaten auf die Liste“: Abhakliste wie im Prototyp. Vorrätiges ist abgewählt;
 * erst „… auf die Liste“ nimmt den Vorschlag an (der Server rechnet und führt Mengen zusammen).
 */
export function ShopSheet({
  pick,
  title,
  onClose,
}: {
  pick: ShoppingPick;
  title: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [sel, setSel] = useState(() => pick.items.map((i) => i.selected));
  const [busy, setBusy] = useState(false);
  const n = sel.filter(Boolean).length;
  const confirm = async () => {
    setBusy(true);
    try {
      await api.vorschlagAnnehmen(pick.proposalId, {
        selected: sel.flatMap((on, i) => (on ? [i] : [])),
      });
      bumpData();
      toast(n === 1 ? "1 Artikel steht auf der Liste" : `${n} Artikel stehen auf der Liste`);
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
      setBusy(false);
    }
  };
  return (
    <BottomSheet
      title={title}
      sub={`${n} von ${pick.items.length}`}
      onClose={onClose}
      foot={
        <button
          className="btn"
          type="button"
          disabled={n === 0 || busy}
          onClick={() => void confirm()}
        >
          {n === 1 ? "1 Artikel auf die Liste" : `${n} Artikel auf die Liste`}
        </button>
      }
    >
      {pick.items.map((it, i) => (
        <div key={`${it.name}-${it.original}`} className="row static">
          <button
            className="chkhit"
            type="button"
            aria-label={`${it.name} ${sel[i] ? "abwählen" : "auswählen"}`}
            aria-pressed={sel[i]}
            onClick={() => setSel((s) => s.map((x, j) => (j === i ? !x : x)))}
          >
            <span className={`chk${sel[i] ? " on" : ""}`}>
              {sel[i] ? <Line name="check" /> : null}
            </span>
          </button>
          <span className="grow">
            <span className="ell">{it.name}</span>
            {it.onList ? (
              <span className="meta ell">
                steht schon auf der Liste{it.onList ? ` (${it.onList})` : ""}
              </span>
            ) : !it.selected ? (
              <span className="meta ell">vermutlich vorrätig</span>
            ) : null}
          </span>
          {it.quantity ? <span className="qty">{it.quantity}</span> : null}
        </div>
      ))}
      {pick.hinweise.map((h) => (
        <p key={h} className="meta" style={{ margin: "10px 0 0" }}>
          {h}
        </p>
      ))}
    </BottomSheet>
  );
}
