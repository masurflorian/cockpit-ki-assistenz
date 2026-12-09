import { useContext, useState } from "react";
import { Link } from "wouter";
import { api, type Recipe, useApi } from "../../api";
import { useAttachProps } from "../../attach";
import { ChatActionsContext } from "../../context";
import { Icon, Line } from "../../icons";

export const recipeMeta = (r: Recipe) =>
  [
    r.totalMinutes ? `${r.totalMinutes} min` : null,
    r.cookedCount ? `${r.cookedCount}× gekocht` : "noch nie gekocht",
  ]
    .filter(Boolean)
    .join(" · ");

/** Reiter „Rezepte“ (Prototyp): Suche, „+“ lässt recherchieren, Liste mit Zeit und „× gekocht“ */
export function Rezepte() {
  const { openChat } = useContext(ChatActionsContext);
  const attach = useAttachProps();
  const { data } = useApi(api.rezepte);
  const [q, setQ] = useState("");
  const needle = q.trim().toLocaleLowerCase("de");
  const rows = (data ?? []).filter(
    (r) => !needle || r.name.toLocaleLowerCase("de").includes(needle),
  );
  return (
    <>
      <div className="add">
        <label style={{ flex: 1, display: "flex", minWidth: 0 }}>
          <span className="sr">Rezept suchen</span>
          <input
            className="inp"
            type="search"
            placeholder="Rezept suchen …"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button
          className="addb"
          type="button"
          aria-label="Neues Rezept recherchieren lassen"
          onClick={() => openChat?.()}
        >
          <Line name="plus" />
        </button>
      </div>
      {data && data.length === 0 ? (
        <div className="empty glass card">
          <Icon name="rezepte" />
          <span>
            Noch keine Rezepte. Schick einen Link in den Chat, dann kommt es ins Kochbuch.
          </span>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <div className="card glass">
          {rows.map((r) => (
            <Link
              key={r.id}
              className="row"
              href={`/rezept/${r.id}`}
              {...attach({ kind: "rezept", label: r.name, detail: recipeMeta(r), ref: r.id })}
            >
              <span className="thumb" style={{ width: 44, height: 44, borderRadius: 12 }}>
                <Icon name="rezepte" />
              </span>
              <span className="grow">
                <span className="ell">{r.name}</span>
                <span className="meta ell">{recipeMeta(r)}</span>
              </span>
              <Line name="chevron" className="chev" />
            </Link>
          ))}
        </div>
      ) : data && data.length > 0 ? (
        <p className="meta" style={{ margin: 0 }}>
          Kein Rezept mit „{q.trim()}“.
        </p>
      ) : null}
    </>
  );
}
