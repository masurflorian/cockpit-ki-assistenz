import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api, type SearchResult } from "../api";
import { type FilledName, Icon } from "../icons";
import { TopBar } from "../shell/Shell";

const GROUP_ICON: Record<string, FilledName> = {
  termine: "kalender",
  todos: "listen",
  listen: "listen",
  notizen: "doc",
  rezepte: "rezepte",
  einkauf: "essen",
  dokumente: "doc",
  vertraege: "vertrag",
  gedaechtnis: "person",
};

/** Suche über alles (Prototyp „Suche“): Eingabe, darunter Treffer nach Thema */
export function Suche() {
  const [q, setQ] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const term = q.trim();
    if (term.length === 1) return;
    let stale = false;
    const t = window.setTimeout(
      () =>
        api
          .suche(term)
          .then((r) => {
            if (!stale) {
              setResult(r);
              setError("");
            }
          })
          .catch((e: unknown) => !stale && setError(e instanceof Error ? e.message : "Fehler")),
      term ? 200 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);

  const total = result?.groups.reduce((n, g) => n + g.hits.length, 0) ?? 0;
  return (
    <>
      <TopBar title="Suche" back={() => history.back()} />
      <label style={{ display: "flex" }}>
        <span className="sr">Suchbegriff</span>
        <input
          className="inp"
          type="search"
          placeholder="Termine, Rezepte, Dokumente …"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: die Seite ist nur zum Suchen da
          autoFocus
        />
      </label>
      {error ? (
        <p className="note warnbox" role="alert">
          {error}
        </p>
      ) : null}
      {result && total === 0 ? (
        <p className="meta" style={{ margin: 0 }}>
          {q.trim() ? "Nichts gefunden." : "Gerade steht nichts an."}
        </p>
      ) : null}
      {result?.groups.map((g) => (
        <section key={g.key} aria-label={g.label} style={{ display: "contents" }}>
          <p className="cap">
            {g.label} · {g.hits.length}
          </p>
          <div className="card glass">
            {g.hits.map((h) => (
              <Link key={`${g.key}-${h.id}`} className="row" href={h.path}>
                <span className="rowic">
                  <Icon name={GROUP_ICON[g.key] ?? "folder"} />
                </span>
                <span className="grow">
                  <span className="ell">{h.title}</span>
                  <span className="meta ell">{h.where}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
