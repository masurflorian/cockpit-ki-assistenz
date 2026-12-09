import type { Db } from "../db/index.js";
import { areaFor } from "../lib/doc-areas.js";
import { nowIso } from "../lib/time.js";
import { inTx } from "../lib/tx.js";
import { getSetting } from "../settings.js";
import type { CookbookService, RecipeInput } from "./cookbook.js";
import type { ListService } from "./lists.js";
import type { NoteService } from "./notes.js";

/** Merker in `settings`: Die Übernahme lief schon (läuft nur einmal). */
export const UMBAU_FLAG = "umbau_nachtglas_daten";

interface Field {
  id: string;
  name: string;
  type: string;
  removedAt?: string | null;
}

interface OldFeat {
  key: string;
  name: string;
  fields: Field[];
  records: { id: string; values: Record<string, unknown>; updatedAt: string }[];
}

export interface UmbauSummary {
  recipes: number;
  meals: number;
  lists: number;
  listItems: number;
  notes: number;
  documents: number;
  lockedDocuments: number;
  skipped: boolean;
}

/** Status-Werte, die als erledigt gelten (Feats ohne Ja/Nein-Feld) */
const DONE_STATUS = /^(erledigt|fertig|gekauft|verschenkt|umgesetzt|done)$/i;

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Wert eines alten Feldes als lesbarer Text (für Notizen und Listeneinträge) */
function asText(f: Field, v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  switch (f.type) {
    case "boolean":
      return v === true ? "ja" : "nein";
    case "money":
      return typeof v === "number" ? `${v.toFixed(2).replace(".", ",")} €` : null;
    case "rating":
      return typeof v === "number" ? `${v} von 5` : null;
    case "duration":
      return typeof v === "number" ? `${v} Min.` : null;
    case "multiselect":
      return Array.isArray(v) ? v.join(", ") : null;
    case "rhythm": {
      const r = v as { every?: number; unit?: string };
      return r.every && r.unit ? `alle ${r.every} ${r.unit}` : null;
    }
    case "ref":
    case "person":
    case "file":
      return null;
    default:
      return typeof v === "string" || typeof v === "number" ? String(v) : null;
  }
}

function readFeats(db: Db): OldFeat[] {
  const sql = db.$client;
  const feats = sql
    .prepare(
      `SELECT f.key, f.name, c.id AS cid, c.definition FROM feats f
       JOIN collections c ON c.feat_id = f.id WHERE f.kind = 'adaptive' ORDER BY f.position`,
    )
    .all() as { key: string; name: string; cid: string; definition: string }[];
  const recs = sql.prepare(
    `SELECT id, "values" AS v, updated_at AS u FROM collection_records
     WHERE collection_id = ? AND deleted_at IS NULL ORDER BY created_at`,
  );
  return feats.map((f) => {
    const def = JSON.parse(f.definition) as { fields?: Field[] };
    return {
      key: f.key,
      name: f.name,
      fields: (def.fields ?? []).filter((x) => !x.removedAt),
      records: (recs.all(f.cid) as { id: string; v: string; u: string }[]).map((r) => ({
        id: r.id,
        values: JSON.parse(r.v) as Record<string, unknown>,
        updatedAt: r.u,
      })),
    };
  });
}

/**
 * Einmalige Übernahme beim Umbau „Nachtglas“ (läuft beim Start, nach den SQL-Migrationen):
 * - Kochbuch und Wochenplan (bisher Feats) → `recipes` und `meal_plan`
 * - Feat „Notizen“ → je Eintrag eine Notiz; alle anderen Feats → Liste (Titel → Eintrag, übrige Felder als Text,
 *   erledigt aus dem Ja/Nein-Feld oder einem Status wie „erledigt“/„gekauft“) (Entscheidung Tom 2026-11-18)
 * - Dokumente: Bereich und „steuerrelevant“ aus Art bzw. Kategorie; was heute über die Kategorie gesperrt ist,
 *   bleibt einzeln gesperrt
 * Die alten Tabellen bleiben unverändert (Rückweg).
 */
export function migrateUmbau(d: {
  db: Db;
  cookbook: CookbookService;
  lists: ListService;
  notes: NoteService;
}): UmbauSummary {
  const sql = d.db.$client;
  const done = sql.prepare("SELECT 1 FROM settings WHERE key = ?").get(UMBAU_FLAG);
  const summary: UmbauSummary = {
    recipes: 0,
    meals: 0,
    lists: 0,
    listItems: 0,
    notes: 0,
    documents: 0,
    lockedDocuments: 0,
    skipped: Boolean(done),
  };
  if (done) return summary;

  inTx(d.db, () => {
    const feats = readFeats(d.db);
    const byName = (f: OldFeat, n: string) => f.fields.find((x) => x.name === n)?.id;
    const recipeIds = new Map<string, string>();

    const book = feats.find((f) => f.key === "kochbuch");
    if (book) {
      for (const r of book.records) {
        const v = (n: string) => {
          const id = byName(book, n);
          return id ? r.values[id] : undefined;
        };
        const input: RecipeInput = {
          name: str(v("Name"))?.trim() || "Rezept",
          kind: str(v("Art")),
          servings: num(v("Portionen")),
          totalMinutes: num(v("Zeit gesamt")),
          ingredients: str(v("Zutaten")) ?? "",
          steps: str(v("Schritte")) ?? "",
          sourceUrl: str(v("Quelle")),
          rating: num(v("Bewertung")),
          notes: str(v("Notiz")) ?? "",
          lastCookedOn: str(v("Zuletzt gekocht")),
          cookedCount: num(v("Anzahl gekocht")) ?? 0,
        };
        recipeIds.set(r.id, d.cookbook.createRecipe(input).recipe.id);
        summary.recipes++;
      }
    }

    const plan = feats.find((f) => f.key === "wochenplan");
    if (plan) {
      for (const r of plan.records) {
        const v = (n: string) => {
          const id = byName(plan, n);
          return id ? r.values[id] : undefined;
        };
        const date = str(v("Tag"))?.slice(0, 10);
        if (!date) continue;
        const ref = v("Rezept") as { id?: string } | undefined;
        const m = d.cookbook.addMeal({
          date,
          dish: str(v("Gericht"))?.trim() || "Essen",
          recipeId: (ref?.id && recipeIds.get(ref.id)) || null,
          servings: num(v("Portionen")),
        }).meal;
        if (v("Gekocht") === true || str(v("Rückmeldung"))) {
          d.cookbook.updateMeal(m.id, {
            cooked: v("Gekocht") === true,
            feedback: str(v("Rückmeldung")),
          });
        }
        summary.meals++;
      }
    }

    for (const f of feats) {
      if (f.key === "kochbuch" || f.key === "wochenplan") continue;
      const title = f.fields.find((x) => x.type === "text") ?? f.fields[0];
      const lineOf = (r: OldFeat["records"][number], skip: Field[]) =>
        f.fields
          .filter((x) => !skip.includes(x))
          .map((x) => {
            const t = asText(x, r.values[x.id]);
            return t ? `${x.name}: ${t}` : null;
          })
          .filter(Boolean)
          .join(" · ");

      if (f.name.trim().toLocaleLowerCase("de") === "notizen") {
        const body = f.fields.find((x) => x.type === "longtext");
        for (const r of f.records) {
          const head = title ? asText(title, r.values[title.id]) : null;
          const text = body ? (asText(body, r.values[body.id]) ?? "") : "";
          const rest = lineOf(r, [title, body].filter(Boolean) as Field[]);
          d.notes.create(head || "Notiz", [text, rest].filter(Boolean).join("\n\n"));
          summary.notes++;
        }
        continue;
      }

      // Alle anderen Feats werden Listen: Titel → Eintrag, übrige Felder hängen am Eintrag; erledigt ist,
      // was im Ja/Nein-Feld „ja“ hat oder dessen Status nach erledigt klingt
      const check = f.fields.find((x) => x.type === "boolean");
      const status = check
        ? undefined
        : f.fields.find((x) => x.type === "select" && x.name === "Status");
      const list = d.lists.create(f.name).list;
      summary.lists++;
      for (const r of f.records) {
        const head = title ? asText(title, r.values[title.id]) : null;
        const rest = lineOf(r, [title, check].filter(Boolean) as Field[]);
        const text = [head, rest].filter(Boolean).join(" · ") || "Eintrag";
        const item = d.lists.addItems(list.id, [text]).items[0];
        const done =
          (check && r.values[check.id] === true) ||
          (status && DONE_STATUS.test(String(r.values[status.id] ?? "")));
        if (item && done) d.lists.setDone(item.id, true);
        summary.listItems++;
      }
    }

    // Dokumente: Bereich ableiten; über die Kategorie Gesperrtes bleibt einzeln gesperrt
    const locked = new Set(getSetting(d.db, "documents").privateCategories);
    const docs = sql.prepare("SELECT id, name, category, private FROM documents").all() as {
      id: string;
      name: string;
      category: string;
      private: number;
    }[];
    const upd = sql.prepare(
      "UPDATE documents SET area = ?, tax_relevant = ?, private = ?, updated_at = ? WHERE id = ?",
    );
    for (const doc of docs) {
      const a = areaFor(doc.name, doc.category);
      const lock = doc.private === 1 || locked.has(doc.category);
      if (lock && doc.private !== 1) summary.lockedDocuments++;
      upd.run(a.area, a.taxRelevant ? 1 : 0, lock ? 1 : 0, nowIso(), doc.id);
      summary.documents++;
    }

    sql
      .prepare("INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)")
      .run(UMBAU_FLAG, JSON.stringify({ ...summary, doneAt: nowIso() }), nowIso());
  });
  return summary;
}
