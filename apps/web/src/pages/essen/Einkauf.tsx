import type { ShoppingItem } from "@cockpit/shared";
import { useEffect, useState } from "react";
import { api, bumpData, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { useToast } from "../../context";
import { Line } from "../../icons";

const HOUR = 60 * 60 * 1000;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Reiter „Einkauf“ (Prototyp): Eingabe, offene Artikel, Erledigt-Kasten (1 Stunde), „Oft gekauft“ */
export function Einkauf() {
  const toast = useToast();
  const attach = useAttachProps();
  const { data, refresh } = useApi(api.einkauf);
  const [text, setText] = useState("");
  const [oft, setOft] = useState(false);
  // Minutenanzeige „noch … min“ und das Verschwinden nach einer Stunde laufen mit der Uhr
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const items = data?.items ?? [];
  // Reihenfolge wie eingetragen (die Bereiche des Supermarkts zeigt die Oberfläche nicht mehr)
  const open = items
    .filter((i) => !i.checkedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = items
    .filter((i) => i.checkedAt && now - Date.parse(i.checkedAt) < HOUR)
    .sort((a, b) => (b.checkedAt ?? "").localeCompare(a.checkedAt ?? ""));
  const onList = new Set(open.map((i) => i.name.toLocaleLowerCase("de")));
  const often = (data?.frequent ?? []).filter((f) => !onList.has(f.name.toLocaleLowerCase("de")));

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      bumpData();
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const add = (name: string) => run(() => api.einkaufHinzufuegen(upper(name.trim())));
  const toggle = (i: ShoppingItem) => run(() => api.einkaufAbhaken(i.id, !i.checkedAt));

  return (
    <>
      <form
        className="add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          void add(text);
          setText("");
        }}
      >
        <label style={{ flex: 1, display: "flex", minWidth: 0 }}>
          <span className="sr">Artikel</span>
          <input
            className="inp"
            placeholder="Was fehlt?"
            value={text}
            onChange={(e) => setText(e.target.value)}
            enterKeyHint="done"
          />
        </label>
        <button className="addb" type="submit" aria-label="Hinzufügen">
          <Line name="plus" />
        </button>
      </form>

      {open.length > 0 ? (
        <div className="card glass">
          {open.map((i) => (
            <div
              key={i.id}
              className="row static"
              {...attach({
                kind: "einkauf",
                label: i.name,
                detail: i.quantity ?? undefined,
                ref: i.id,
              })}
            >
              <button
                className="chkhit"
                type="button"
                aria-label={`${i.name} abhaken`}
                onClick={() => void toggle(i)}
              >
                <span className="chk" />
              </button>
              <span className="grow ell">{i.name}</span>
              {i.quantity ? <span className="qty">{i.quantity}</span> : null}
            </div>
          ))}
        </div>
      ) : data ? (
        <p className="meta" style={{ textAlign: "center", padding: "16px 0", margin: 0 }}>
          Alles da. Die Liste ist leer.
        </p>
      ) : null}

      {done.length > 0 ? (
        <div className="donebox">
          <div className="donehead">
            <Line name="check" />
            <span>Erledigt · {done.length}</span>
            <span className="meta ml-auto" style={{ fontSize: "calc(12px * var(--text-scale))" }}>
              verschwindet nach 1 Stunde
            </span>
          </div>
          {done.map((i) => (
            <div key={i.id} className="donerow">
              <button
                className="chkhit"
                type="button"
                aria-label={`${i.name} wieder offen`}
                onClick={() => void toggle(i)}
              >
                <span className="chk on" style={{ width: 24, height: 24, borderRadius: 12 }}>
                  <Line name="check" />
                </span>
              </button>
              <span className="grow done ell">{i.name}</span>
              <span
                className="meta"
                style={{ fontSize: "calc(12px * var(--text-scale))", flex: "none" }}
              >
                noch {Math.max(1, 60 - Math.floor((now - Date.parse(i.checkedAt ?? "")) / 60000))}{" "}
                min
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="card glass">
        <button
          className="fold"
          type="button"
          aria-expanded={oft}
          onClick={() => setOft((o) => !o)}
        >
          Oft gekauft
          <Line name={oft ? "up" : "collapse"} />
        </button>
        {oft ? (
          <div className="chips">
            {often.map((o) => (
              <button key={o.name} className="chip" type="button" onClick={() => void add(o.name)}>
                <Line name="plus" />
                {o.name}
              </button>
            ))}
            {often.length === 0 ? (
              <span className="meta">Alles Übliche steht schon drauf.</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
