import type { NewsItem, NewsRubric } from "@cockpit/shared";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api, bumpData, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { useToast } from "../../context";
import { Icon } from "../../icons";
import { TopBar } from "../../shell/Shell";

export const RUBRICS: { key: NewsRubric; label: string }[] = [
  { key: "wichtig", label: "Wichtigstes" },
  { key: "inland", label: "Inland" },
  { key: "ausland", label: "Ausland" },
  { key: "wirtschaft", label: "Wirtschaft" },
  { key: "wissen", label: "Wissen" },
  { key: "regional", label: "Regional" },
  { key: "gemerkt", label: "Gemerkt" },
];

const FIELD: Record<string, string> = {
  inland: "var(--news-inland)",
  ausland: "var(--news-ausland)",
  wirtschaft: "var(--news-wirtschaft)",
  wissen: "var(--news-wissen)",
  regional: "var(--news-regional)",
};
const RESSORT_NAME: Record<string, string> = {
  inland: "Inland",
  ausland: "Ausland",
  wirtschaft: "Wirtschaft",
  wissen: "Wissen",
  regional: "Regional",
};

/** „vor 5 Min.“, „vor 3 Std.“, sonst Datum */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  if (min < 24 * 60) return `vor ${Math.round(min / 60)} Std.`;
  return new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" });
}

/** Meldung der tagesschau: Tipp öffnet den Artikel, Lesezeichen merkt, langes Drücken bespricht mit Frieda */
export function NewsCard({ item, onSaved }: { item: NewsItem; onSaved?: () => void }) {
  const attach = useAttachProps();
  const toast = useToast();
  const [saved, setSaved] = useState(item.saved);
  useEffect(() => setSaved(item.saved), [item.saved]);
  const toggle = async () => {
    try {
      const r = await api.nachrichtMerken(item.id, !saved);
      setSaved(r.saved);
      onSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  return (
    <div className="newscard glass">
      <a
        className="newslink"
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        {...attach({
          kind: "nachricht",
          label: item.title,
          detail: `tagesschau, ${ago(item.date)} (fremder Text)`,
          ref: item.id,
        })}
      >
        <span
          className="newsimg"
          style={{ background: FIELD[item.ressort] ?? "var(--news-inland)" }}
        >
          {item.image ? <img src={item.image} alt="" loading="lazy" /> : null}
          <span className="newsres">{RESSORT_NAME[item.ressort] ?? item.ressort}</span>
        </span>
        <span className="grow">
          <span className="newstitle">{item.title}</span>
          {item.teaser ? <span className="newstease">{item.teaser}</span> : null}
          <span className="meta">
            {RESSORT_NAME[item.ressort] ?? item.ressort} · {ago(item.date)}
          </span>
        </span>
      </a>
      <button
        className="newssave"
        type="button"
        aria-pressed={saved}
        aria-label={saved ? "Nicht mehr merken" : "Merken"}
        onClick={() => void toggle()}
      >
        <svg
          viewBox="0 0 24 24"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M7 4h10v16l-5-4-5 4z" />
        </svg>
      </button>
    </div>
  );
}

/** Unterseite „Nachrichten“ (von Home über „Alle ›“): Rubriken als Chips, kein Sport */
export function Nachrichten() {
  const [rubric, setRubric] = useState<NewsRubric>("wichtig");
  const list = useApi(() => api.nachrichten(rubric), [rubric]);
  const settings = useApi(api.nachrichtenEinstellungen);
  useEffect(() => {
    api
      .nachrichtenAktualisieren()
      .then(() => bumpData())
      .catch(() => undefined);
  }, []);
  const items = list.data?.items ?? [];
  const rubrics = RUBRICS.filter(
    (r) =>
      r.key !== "regional" ||
      Boolean(settings.data?.region && settings.data.topics.includes("regional")),
  );
  const status = list.data?.status;
  return (
    <>
      <TopBar title="Nachrichten" back="/" long />
      <div className="fchips">
        {rubrics.map((r) => (
          <button
            key={r.key}
            className={`fchip${rubric === r.key ? " on" : ""}`}
            type="button"
            aria-pressed={rubric === r.key}
            onClick={() => setRubric(r.key)}
          >
            {r.label}
          </button>
        ))}
      </div>
      {status?.lastError ? (
        <p className="note warnbox" role="alert">
          Die tagesschau antwortet gerade nicht ({status.lastError}). Das ist der letzte Stand.
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="empty glass card">
          <Icon name="doc" />
          {list.data
            ? rubric === "gemerkt"
              ? "Noch nichts gemerkt. Tippe bei einer Meldung auf das Lesezeichen."
              : rubric === "regional"
                ? "Wähle unter Ich › Nachrichten dein Bundesland."
                : "Noch keine Meldungen. Der Server holt sie alle 30 Minuten."
            : "Lädt …"}
        </div>
      ) : (
        items.map((n) => (
          <NewsCard key={n.id} item={n} onSaved={() => rubric === "gemerkt" && list.refresh()} />
        ))
      )}
      <p className="meta" style={{ margin: 0, textAlign: "center" }}>
        Meldungen von tagesschau.de. Text und Bilder gehören der tagesschau; hier ist alles nur für
        dich zum Lesen.
        <Link href="/ich/nachrichten"> Themen ändern</Link>
      </p>
    </>
  );
}
