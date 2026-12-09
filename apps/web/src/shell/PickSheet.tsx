import { useState } from "react";
import { Line } from "../icons";
import { BottomSheet } from "./BottomSheet";

export interface PickOption {
  key: string;
  label: string;
  sub?: string;
  on?: boolean;
}

/**
 * Auswahl im Bottom-Sheet (Prototyp „isPick“): eine Zeile je Möglichkeit, die gewählte mit Haken.
 * Mit `onDone` wird es eine Mehrfachauswahl: Antippen setzt Haken, „Übernehmen“ liefert alle gewählten.
 */
export function PickSheet({
  title,
  sub,
  options,
  onPick,
  onDone,
  onClose,
}: {
  title: string;
  sub?: string;
  options: PickOption[];
  onPick?: (key: string) => void;
  onDone?: (keys: string[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState(
    () => new Set(options.filter((o) => o.on).map((o) => o.key)),
  );
  const isOn = (o: PickOption) => (onDone ? picked.has(o.key) : (o.on ?? false));
  const tap = (key: string) => {
    if (!onDone) return onPick?.(key);
    setPicked((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });
  };
  return (
    <BottomSheet title={title} sub={sub} onClose={onClose}>
      {options.map((o) => (
        <button
          key={o.key}
          className="row"
          type="button"
          aria-pressed={isOn(o)}
          onClick={() => tap(o.key)}
        >
          <span className="grow">
            <span className="ell">{o.label}</span>
            {o.sub ? <span className="meta ell">{o.sub}</span> : null}
          </span>
          {isOn(o) ? <Line name="check" className="chev ok" /> : null}
        </button>
      ))}
      {onDone ? (
        <button
          className="btn"
          type="button"
          style={{ marginTop: 8 }}
          onClick={() => onDone(options.filter((o) => picked.has(o.key)).map((o) => o.key))}
        >
          {picked.size === 0 ? "Nichts planen" : `Übernehmen (${picked.size})`}
        </button>
      ) : null}
    </BottomSheet>
  );
}
