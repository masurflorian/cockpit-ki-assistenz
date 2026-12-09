import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api, useApi } from "../../api";
import { Icon, Line } from "../../icons";
import { FOLDERS, fileCount, inFolder, sortDocs } from "./docFiles";
import { FileRow, FolderIcon, LockMark } from "./files";

/** Büro › Dokumente (Prototyp): Pfadzeile, Suche, Ordner, zuletzt abgelegt */
export function Dokumente() {
  const all = useApi(() => api.dokumente());
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  // Suche erst, wenn kurz nicht getippt wurde (sucht auch im gelesenen Text)
  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);
  const found = useApi(() => (q ? api.dokumente(q) : Promise.resolve(null)), [q]);

  const docs = all.data ?? [];
  const recent = [...docs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  const hits = found.data ? sortDocs(found.data, "datum") : null;

  return (
    <>
      <div className="crumb">
        <Icon name="folder" />
        <span>Dokumente</span>
        <span className="meta" style={{ marginLeft: "auto" }}>
          {all.data ? fileCount(docs.length) : ""}
        </span>
      </div>
      <label className="search">
        <Line name="search" />
        <span className="sr">In Dokumenten suchen</span>
        <input
          placeholder="In Dokumenten suchen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      {query.trim() ? (
        <>
          <p className="cap">
            {hits
              ? hits.length === 1
                ? "1 Datei gefunden"
                : `${hits.length} Dateien gefunden`
              : "Sucht …"}
          </p>
          {hits && hits.length > 0 ? (
            <div className="card glass">
              {hits.map((d) => (
                <FileRow key={d.id} doc={d} />
              ))}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="card glass">
            {FOLDERS.map((f) => {
              const n = docs.filter((d) => inFolder(f.key, d)).length;
              return (
                <Link
                  key={f.key}
                  href={`/dokumente/${f.key}`}
                  className="row"
                  style={{ minHeight: 58 }}
                  aria-label={`Ordner ${f.label}, ${fileCount(n)}${f.priv ? ", privat" : ""}${f.smart ? ", automatisch" : ""}`}
                >
                  <FolderIcon smart={!!f.smart} />
                  <span className="grow">
                    <span className="ell" style={{ fontWeight: 600 }}>
                      {f.label}
                    </span>
                    {f.smart ? (
                      <span
                        className="meta ell"
                        style={{ fontSize: "calc(12px * var(--text-scale))" }}
                      >
                        sammelt automatisch
                      </span>
                    ) : null}
                  </span>
                  {f.priv ? <LockMark /> : null}
                  <span className="meta" style={{ flex: "none", minWidth: 20, textAlign: "right" }}>
                    {all.data ? n : ""}
                  </span>
                  <Line name="chevron" className="chev" />
                </Link>
              );
            })}
          </div>
          {recent.length > 0 ? (
            <>
              <div className="crumb" style={{ marginTop: 6 }}>
                <span className="cap" style={{ margin: 0 }}>
                  Zuletzt
                </span>
              </div>
              <div className="card glass">
                {recent.map((d) => (
                  <FileRow key={d.id} doc={d} />
                ))}
              </div>
            </>
          ) : all.data ? (
            <p className="meta" style={{ margin: 0, textAlign: "center" }}>
              Noch nichts abgelegt. Über „+“ scannen oder eine Datei auswählen.
            </p>
          ) : null}
        </>
      )}
    </>
  );
}
