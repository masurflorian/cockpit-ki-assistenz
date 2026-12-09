import type { Recurrence } from "@cockpit/shared";
import { Line } from "./icons";

const WDL = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** „alle 3 Tage“, „jeden Mittwoch“, „jeden Monat“ … (für Todos und Termine) */
export function repeatLabel(r: Recurrence | null, date: string | null): string {
  if (!r) return "";
  const n = r.interval ?? 1;
  switch (r.freq) {
    case "daily":
      return n === 1 ? "jeden Tag" : `alle ${n} Tage`;
    case "weekly":
      if (n === 1 && date) return `jeden ${WDL[at(date).getUTCDay()]}`;
      return n === 1 ? "jede Woche" : `alle ${n} Wochen`;
    case "monthly":
      return n === 1 ? "jeden Monat" : `alle ${n} Monate`;
    case "yearly":
      return n === 1 ? "jedes Jahr" : `alle ${n} Jahre`;
  }
}

const FREQS: [Recurrence["freq"] | null, string][] = [
  [null, "Keine"],
  ["daily", "Tag"],
  ["weekly", "Woche"],
  ["monthly", "Monat"],
  ["yearly", "Jahr"],
];

/** Wiederholung wählen: Keine/Tag/Woche/Monat/Jahr und Abstand */
export function RepeatPicker({
  value,
  date,
  onChange,
}: {
  value: Recurrence | null;
  /** Bezugstag für „jeden Mittwoch“ */
  date: string | null;
  onChange: (r: Recurrence | null) => void;
}) {
  const interval = value?.interval ?? 1;
  const set = (n: number) =>
    value && onChange({ ...value, interval: Math.min(365, Math.max(1, n)) });
  return (
    <>
      <div className="seg3 seg5">
        {FREQS.map(([f, l]) => (
          <button
            key={l}
            className={`s3${(value?.freq ?? null) === f ? " on" : ""}`}
            type="button"
            aria-pressed={(value?.freq ?? null) === f}
            onClick={() => onChange(f ? { freq: f, interval } : null)}
          >
            {l}
          </button>
        ))}
      </div>
      {value ? (
        <div className="row static" style={{ justifyContent: "space-between" }}>
          <span>{repeatLabel(value, date)}</span>
          <div className="stepper">
            <button
              className="ib"
              type="button"
              aria-label="Kleinerer Abstand"
              disabled={interval <= 1}
              onClick={() => set(interval - 1)}
            >
              <Line name="minus" />
            </button>
            <span>{interval}</span>
            <button
              className="ib"
              type="button"
              aria-label="Größerer Abstand"
              onClick={() => set(interval + 1)}
            >
              <Line name="plus" />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
