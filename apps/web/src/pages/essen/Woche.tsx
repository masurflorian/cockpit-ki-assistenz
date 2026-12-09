import { useContext, useState } from "react";
import { api, bumpData, type Meal, type ShoppingPick, useApi } from "../../api";
import { ChatActionsContext, useToast } from "../../context";
import { Line } from "../../icons";
import { PickSheet } from "../../shell/PickSheet";
import { addDays, isoWeek, longDay, range, shortWeekday } from "./dates";
import { ShopSheet } from "./ShopSheet";

/** Reiter „Woche“ (Prototyp): ein Essen je Tag, „gekocht?“, Gericht wählen, Einkauf für die Woche */
export function Woche() {
  const toast = useToast();
  const { ask } = useContext(ChatActionsContext);
  const week = useApi(api.wochenplan);
  const recipes = useApi(api.rezepte).data ?? [];
  const [pickDay, setPickDay] = useState<string | null>(null);
  const [shop, setShop] = useState<ShoppingPick | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      bumpData();
      await week.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };

  const w = week.data;
  if (!w) return null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(w.von, i));
  const mealsOn = (d: string) => w.meals.filter((m) => m.date === d);
  const recipeName = (m: Meal) => recipes.find((r) => r.id === m.recipeId)?.name ?? m.dish;

  // Mehrere Gerichte je Tag (Mittag, Abendbrot, Kuchen, Beilage): gewählte Rezepte anlegen, abgewählte entfernen.
  // Freie Gerichte ohne Rezept (z. B. von der Assistentin) stehen als eigene Zeilen in der Auswahl.
  const choose = (day: string, keys: string[]) => {
    const meals = mealsOn(day);
    const want = new Set(keys);
    setPickDay(null);
    void run(async () => {
      for (const m of meals) {
        const key = m.recipeId ?? `m:${m.id}`;
        if (!want.has(key)) await api.essenEntfernen(m.id);
      }
      for (const r of recipes)
        if (want.has(r.id) && !meals.some((m) => m.recipeId === r.id))
          await api.essenPlanen({ date: day, dish: r.name, recipeId: r.id });
    });
  };

  const weekShopping = async () => {
    try {
      setShop(await api.wocheEinkauf());
    } catch (e) {
      toast(e instanceof Error ? e.message : "Hat nicht geklappt");
    }
  };

  return (
    <>
      <p className="meta" style={{ margin: "0 4px" }}>
        KW {isoWeek(w.von)} · {range(w.von, w.bis)}
      </p>
      <div className="card glass">
        {days.map((d) => {
          const meals = mealsOn(d);
          const isToday = d === w.heute;
          return (
            <div key={d} className="row static" style={{ alignItems: "flex-start" }}>
              <span
                className="time"
                style={{
                  color: isToday ? "var(--accent)" : "var(--ink-2)",
                  width: 40,
                  lineHeight: "56px",
                }}
              >
                {shortWeekday(d)}
              </span>
              <div
                className="grow"
                style={{ display: "flex", flexDirection: "column", minWidth: 0 }}
              >
                {meals.length === 0 ? (
                  <button
                    type="button"
                    className="weekdish"
                    style={{ color: "var(--ink-3)" }}
                    onClick={() => setPickDay(d)}
                  >
                    <span className="ell">nichts geplant</span>
                  </button>
                ) : (
                  meals.map((m) => (
                    <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <button type="button" className="weekdish" onClick={() => setPickDay(d)}>
                        <span className="ell">{recipeName(m)}</span>
                      </button>
                      {d <= w.heute ? (
                        <button
                          className={`pill${m.cooked ? " on" : ""}`}
                          type="button"
                          aria-pressed={m.cooked}
                          aria-label={`${recipeName(m)} ${m.cooked ? "gekocht" : "gekocht?"}`}
                          onClick={() => void run(() => api.essenGekocht(m.id, !m.cooked))}
                        >
                          {m.cooked ? "gekocht" : "gekocht?"}
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
              <button
                className="iconbtn"
                type="button"
                aria-label={`${longDay(d)}: Gerichte wählen`}
                style={{ marginTop: 6 }}
                onClick={() => setPickDay(d)}
              >
                <Line name="edit" />
              </button>
            </div>
          );
        })}
      </div>
      <div className="btns">
        <button
          className="btn btn2"
          type="button"
          onClick={() =>
            ask(
              `Plan mit mir das Essen für KW ${isoWeek(w.von)} (${range(w.von, w.bis)}): schau, was schon steht, und schlag mir für die freien Tage Gerichte aus dem Kochbuch vor.`,
            )
          }
        >
          Essen planen
        </button>
        <button className="btn" type="button" onClick={() => void weekShopping()}>
          Zum Einkauf hinzufügen
        </button>
      </div>

      {pickDay ? (
        <PickSheet
          title={longDay(pickDay)}
          sub="Ein oder mehrere Gerichte"
          options={[
            ...mealsOn(pickDay)
              .filter((m) => !m.recipeId)
              .map((m) => ({ key: `m:${m.id}`, label: m.dish, sub: "ohne Rezept", on: true })),
            ...recipes.map((r) => ({
              key: r.id,
              label: r.name,
              sub: r.totalMinutes ? `${r.totalMinutes} min` : undefined,
              on: mealsOn(pickDay).some((m) => m.recipeId === r.id),
            })),
          ]}
          onDone={(keys) => choose(pickDay, keys)}
          onClose={() => setPickDay(null)}
        />
      ) : null}
      {shop ? (
        <ShopSheet pick={shop} title="Einkauf für die Woche" onClose={() => setShop(null)} />
      ) : null}
    </>
  );
}
