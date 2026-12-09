import type { NewsSettings } from "@cockpit/shared";
import { useEffect, useState } from "react";
import { api, useApi } from "../../api";
import { useToast } from "../../context";

export const REGIONS = [
  "Baden-Württemberg",
  "Bayern",
  "Berlin",
  "Brandenburg",
  "Bremen",
  "Hamburg",
  "Hessen",
  "Mecklenburg-Vorpommern",
  "Niedersachsen",
  "Nordrhein-Westfalen",
  "Rheinland-Pfalz",
  "Saarland",
  "Sachsen",
  "Sachsen-Anhalt",
  "Schleswig-Holstein",
  "Thüringen",
];
const TOPICS: { key: NewsSettings["topics"][number]; label: string }[] = [
  { key: "inland", label: "Inland" },
  { key: "ausland", label: "Ausland" },
  { key: "wirtschaft", label: "Wirtschaft" },
  { key: "wissen", label: "Wissen" },
  { key: "regional", label: "Regional" },
];

/** Ich › Nachrichten: Themen, Bundesland, Zahl der Schlagzeilen auf Home */
export function NachrichtenEinstellungen() {
  const loaded = useApi(api.nachrichtenEinstellungen);
  const toast = useToast();
  const [s, setS] = useState<NewsSettings | null>(null);
  useEffect(() => {
    if (loaded.data) setS(loaded.data);
  }, [loaded.data]);
  if (!s) return null;
  const save = async (next: NewsSettings) => {
    setS(next);
    try {
      await api.nachrichtenEinstellungenSpeichern(next);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  return (
    <div className="form">
      <p className="cap">Themen</p>
      <div className="card glass">
        {TOPICS.map((t) => (
          <label key={t.key} className="cleanrow" style={{ padding: "12px 16px" }}>
            <input
              type="checkbox"
              checked={s.topics.includes(t.key)}
              onChange={(e) =>
                void save({
                  ...s,
                  topics: e.target.checked
                    ? [...s.topics, t.key]
                    : s.topics.filter((x) => x !== t.key),
                })
              }
            />
            <span className="grow">{t.label}</span>
          </label>
        ))}
      </div>
      <label className="flabel">
        <span className="meta">Bundesland für „Regional“</span>
        <select
          className="inp"
          value={s.region ?? ""}
          onChange={(e) =>
            void save({ ...s, region: e.target.value ? Number(e.target.value) : null })
          }
        >
          <option value="">Keins</option>
          {REGIONS.map((r, i) => (
            <option key={r} value={i + 1}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <label className="flabel">
        <span className="meta">Schlagzeilen auf Home</span>
        <select
          className="inp"
          value={s.homeCount}
          onChange={(e) => void save({ ...s, homeCount: Number(e.target.value) })}
        >
          {[0, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n === 0 ? "Keine" : n}
            </option>
          ))}
        </select>
      </label>
      <p className="meta" style={{ margin: 0 }}>
        Der Server holt die Meldungen alle 30 Minuten von der tagesschau. Sport und Videos bleiben
        draußen. Frieda liest sie nur, wenn du nach Nachrichten fragst.
      </p>
    </div>
  );
}
