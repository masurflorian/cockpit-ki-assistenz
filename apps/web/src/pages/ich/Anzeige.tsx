import { useState } from "react";
import { Line } from "../../icons";
import { readTextSize, saveTextSize, type TextSize } from "../../textSize";

const OPTIONS: { key: TextSize; label: string; sub: string }[] = [
  { key: "normal", label: "Normal", sub: "Wie bisher" },
  { key: "klein", label: "Klein", sub: "Mehr passt auf den Bildschirm" },
];

/** Ich › Anzeige: Schriftgröße für dieses Gerät */
export function Anzeige() {
  const [size, setSize] = useState<TextSize>(readTextSize);
  return (
    <>
      <p className="cap">Schriftgröße</p>
      <div className="card glass">
        {OPTIONS.map((o) => (
          <button
            key={o.key}
            className="row"
            type="button"
            aria-pressed={size === o.key}
            onClick={() => {
              saveTextSize(o.key);
              setSize(o.key);
            }}
          >
            <span className="grow">
              <span className="ell">{o.label}</span>
              <span className="meta ell">{o.sub}</span>
            </span>
            {size === o.key ? <Line name="check" className="chev ok" /> : null}
          </button>
        ))}
      </div>
      <p className="meta" style={{ margin: 0, textAlign: "center" }}>
        Gilt nur für dieses Gerät.
      </p>
    </>
  );
}
