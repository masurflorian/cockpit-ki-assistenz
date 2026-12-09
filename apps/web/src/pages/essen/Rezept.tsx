import { useContext, useState } from "react";
import { useParams } from "wouter";
import { api, bumpData, type ShoppingPick, useApi } from "../../api";
import { ChatActionsContext, useAssistantName, usePageDetail, useToast } from "../../context";
import { Line } from "../../icons";
import { PickSheet } from "../../shell/PickSheet";
import { TopBar } from "../../shell/Shell";
import { addDays, longDay } from "./dates";
import { recipeMeta } from "./Rezepte";
import { ingredientLines, scaleQty, stepLines } from "./recipeText";
import { ShopSheet } from "./ShopSheet";

const today = () => new Date().toLocaleDateString("sv-SE");

/** Rezept-Detail (Prototyp): Portionen, Zutaten, Schritte, auf die Liste, planen, gekocht, besprechen */
export function Rezept() {
  const { id } = useParams<{ id: string }>();
  const name = useAssistantName();
  const toast = useToast();
  const { discuss } = useContext(ChatActionsContext);
  const { data: r, error, refresh } = useApi(() => api.rezept(id ?? ""), [id]);
  const shopping = useApi(api.einkauf).data;
  const [servings, setServings] = useState<number | null>(null);
  const [shop, setShop] = useState<ShoppingPick | null>(null);
  const [planning, setPlanning] = useState(false);
  usePageDetail(r ? `Rezept „${r.name}“` : undefined);

  if (error)
    return (
      <>
        <TopBar title="Rezept" back="/essen/rezepte" />
        <p className="note warnbox" role="alert">
          {error}
        </p>
      </>
    );
  if (!r) return <TopBar title="Rezept" back="/essen/rezepte" />;

  const base = r.servings;
  const shown = servings ?? base ?? 2;
  const factor = base ? shown / base : 1;
  const onList = new Set(
    (shopping?.items ?? []).filter((i) => !i.checkedAt).map((i) => i.name.toLocaleLowerCase("de")),
  );
  const isOnList = (n: string) =>
    [...onList].some((x) => n.toLocaleLowerCase("de").includes(x) && x.length > 2);
  const attachment = { kind: "rezept" as const, label: r.name, detail: recipeMeta(r), ref: r.id };

  const toList = async () => {
    try {
      setShop(await api.rezeptEinkauf(r.id, base ? shown : undefined));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const cooked = async () => {
    try {
      await api.rezeptGekocht(r.id);
      bumpData();
      await refresh();
      toast(`„${r.name}“ als gekocht eingetragen`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };
  const plan = async (day: string) => {
    setPlanning(false);
    try {
      await api.essenPlanen({ date: day, dish: r.name, recipeId: r.id });
      bumpData();
      toast(`Geplant für ${longDay(day)}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };

  return (
    <>
      <TopBar title="Rezept" back={() => history.back()} long />
      <div>
        <h2 style={{ margin: 0, fontSize: "calc(26px * var(--text-scale))", fontWeight: 800 }}>
          {r.name}
        </h2>
        <span className="meta">{recipeMeta(r)}</span>
      </div>
      <div className="card glass">
        <div className="row static" style={{ justifyContent: "space-between" }}>
          <span>Portionen</span>
          {base ? (
            <div className="stepper">
              <button
                className="ib"
                type="button"
                aria-label="Weniger Portionen"
                disabled={shown <= 1}
                onClick={() => setServings(Math.max(1, shown - 1))}
              >
                <Line name="minus" />
              </button>
              <span>
                {shown} {shown === 1 ? "Portion" : "Portionen"}
              </span>
              <button
                className="ib"
                type="button"
                aria-label="Mehr Portionen"
                disabled={shown >= 12}
                onClick={() => setServings(Math.min(12, shown + 1))}
              >
                <Line name="plus" />
              </button>
            </div>
          ) : (
            <span className="meta">nicht angegeben</span>
          )}
        </div>
      </div>

      <p className="cap">Zutaten</p>
      <div className="card glass">
        {ingredientLines(r.ingredients).map((z, i) =>
          z.kind === "head" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: Zeilen eines Texts
            <p key={i} className="cap" style={{ margin: "12px 0 4px" }}>
              {z.text}
            </p>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: Zeilen eines Texts
            <div key={i} className="row static" style={{ minHeight: 48 }}>
              <span className="grow">{z.name}</span>
              {z.qty ? <span className="qty">{scaleQty(z.qty, factor)}</span> : null}
              {isOnList(z.name) ? (
                <span className="meta ok" style={{ flex: "none" }}>
                  auf Liste
                </span>
              ) : null}
            </div>
          ),
        )}
        {!r.ingredients.trim() ? <p className="meta">Keine Zutaten eingetragen.</p> : null}
      </div>

      <p className="cap">So geht's</p>
      <div className="card glass">
        {stepLines(r.steps).map((st, i) =>
          st.kind === "head" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: Zeilen eines Texts
            <p key={i} className="cap" style={{ margin: "12px 0 4px" }}>
              {st.text}
            </p>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: Zeilen eines Texts
            <div key={i} className="step">
              <span className="stepn">{st.n}</span>
              <span>{st.text}</span>
            </div>
          ),
        )}
        {!r.steps.trim() ? <p className="meta">Keine Schritte eingetragen.</p> : null}
      </div>
      {r.sourceUrl ? (
        <a className="meta" href={r.sourceUrl} target="_blank" rel="noreferrer noopener">
          Quelle: {new URL(r.sourceUrl).hostname.replace(/^www\./, "")}
        </a>
      ) : null}
      {r.notes ? <p className="body">{r.notes}</p> : null}

      <div className="btns">
        <button className="btn" type="button" onClick={() => void toList()}>
          Zutaten auf die Liste
        </button>
        <div className="btnrow">
          <button className="btn btn2" type="button" onClick={() => setPlanning(true)}>
            Planen
          </button>
          <button className="btn btn2" type="button" onClick={() => void cooked()}>
            Gekocht
          </button>
        </div>
        <button className="btn btn2" type="button" onClick={() => discuss?.(attachment)}>
          Mit {name} besprechen
        </button>
      </div>

      {shop ? (
        <ShopSheet pick={shop} title={`Zutaten: ${r.name}`} onClose={() => setShop(null)} />
      ) : null}
      {planning ? (
        <PickSheet
          title={`${r.name} planen`}
          sub="Tag wählen"
          options={Array.from({ length: 7 }, (_, i) => {
            const d = addDays(today(), i);
            return { key: d, label: longDay(d), sub: i === 0 ? "heute" : undefined };
          })}
          onPick={(d) => void plan(d)}
          onClose={() => setPlanning(false)}
        />
      ) : null}
    </>
  );
}
