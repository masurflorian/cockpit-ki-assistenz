import { AppError } from "../lib/errors.js";
import { getSetting, MAX_PANTRY, setSetting } from "../settings.js";
import type { ActivityService, Change, ToolCategory } from "./activity.js";
import type { CookbookService } from "./cookbook.js";
import type { Proposal, ProposalService } from "./proposals.js";
import type { RecipePayload } from "./recipes.js";
import type { ShoppingService } from "./shopping.js";
import type { ShoppingPickPayload } from "./shopping-plan.js";

export interface ProposalDeps {
  proposals: ProposalService;
  activity: ActivityService;
  cookbook: CookbookService;
  shopping: ShoppingService;
  db: import("../db/index.js").Db;
}

interface Outcome {
  tool: string;
  category: ToolCategory;
  summary: string;
  input: unknown;
  changes: Change[];
  result: Record<string, unknown>;
}

function applyRecipe(d: ProposalDeps, p: Proposal): Outcome {
  const pl = p.payload as unknown as RecipePayload;
  const r = d.cookbook.createRecipe(pl.recipe);
  return {
    tool: "rezept_speichern",
    category: "intern",
    summary: `Rezept „${pl.title}“ im Kochbuch gespeichert`,
    input: { title: pl.title },
    changes: r.changes,
    result: { recipeId: r.recipe.id, title: pl.title },
  };
}

/** Angaben aus dem Klick auf die Karte. Der Server übernimmt nur Nummern aus dem gespeicherten Vorschlag, nie Inhalte. */
export interface AcceptOpts {
  sessionId?: string | null;
  selected?: number[];
}

function applyShopping(d: ProposalDeps, p: Proposal, opts: AcceptOpts): Outcome {
  const pl = p.payload as unknown as ShoppingPickPayload;
  const all = pl.items.map((_, i) => i);
  const indices = opts.selected ?? all.filter((i) => pl.items[i]?.selected);
  if (
    new Set(indices).size !== indices.length ||
    indices.some((i) => !Number.isInteger(i) || i < 0 || i >= pl.items.length)
  ) {
    throw new AppError(400, "Die Auswahl passt nicht zum Vorschlag.");
  }
  const chosen = indices.map((i) => pl.items[i] as ShoppingPickPayload["items"][number]);
  const r = d.shopping.addMerged(
    chosen.map((it) => ({
      name: it.name.slice(0, 120),
      ...(it.quantity ? { quantity: it.quantity.slice(0, 60) } : {}),
    })),
  );
  // Was nicht gekauft wird, gilt als vorrätig und ist nächstes Mal vorab abgewählt
  const norm = (s: string) => s.trim().toLocaleLowerCase("de");
  const picked = new Set(chosen.map((it) => norm(it.name)));
  const skipped = pl.items.filter((_, i) => !indices.includes(i)).map((it) => norm(it.name));
  const rest = getSetting(d.db, "pantry").names.filter(
    (n) => !picked.has(n) && !skipped.includes(n),
  );
  setSetting(d.db, "pantry", { names: [...rest, ...skipped].slice(-MAX_PANTRY) });
  return {
    tool: "rezept_einkauf",
    category: "intern",
    summary: `${chosen.length} Zutaten von „${pl.recipeName}“ auf die Einkaufsliste gesetzt`,
    input: { recipe: pl.recipeName, count: chosen.length },
    changes: r.changes,
    result: { added: r.added, merged: r.merged, skipped: skipped.length },
  };
}

type Handler = (d: ProposalDeps, p: Proposal, opts: AcceptOpts) => Outcome;

/** Wie jede Art von Vorschlag ausgeführt wird (Recherche läuft über `ResearchService`). */
export const HANDLERS: Partial<Record<Proposal["kind"], Handler>> = {
  recipe: applyRecipe,
  shopping: applyShopping,
};

/**
 * Vorschlag annehmen: Änderung ausführen, Aktivität mit „bestätigt“ schreiben, Ergebnis speichern.
 * Ein zweites Annehmen liefert dasselbe Ergebnis (inkl. `logId`) und ändert nichts.
 */
export function acceptProposal(d: ProposalDeps, id: string, opts: AcceptOpts = {}) {
  const r = d.proposals.accept(id, (p) => {
    const handler = HANDLERS[p.kind];
    if (!handler) throw new Error(`Vorschlag „${p.kind}“ kann noch nicht angenommen werden.`);
    const o = handler(d, p, opts);
    const logId =
      o.changes.length === 0
        ? null
        : d.activity.record({
            sessionId: opts.sessionId ?? p.sessionId,
            tool: o.tool,
            category: o.category,
            input: o.input,
            approval: "bestaetigt",
            summary: o.summary,
            changes: o.changes,
          });
    return { ...o.result, logId };
  });
  return { status: "accepted" as const, result: r.result, repeated: r.repeated };
}
