import { describe, expect, it } from "vitest";
import { getSetting, setSetting } from "../settings.js";
import { testApp } from "../test-helpers.js";
import { migrateUmbau } from "./umbau-migration.js";

// Nur erfundene Feats, Einträge und Dokumente
type Ctx = Awaited<ReturnType<typeof testApp>>;
let n = 0;

function feat(
  ctx: Ctx,
  key: string,
  name: string,
  fields: { name: string; type: string }[],
  records: Record<string, unknown>[],
) {
  const sql = ctx.db.$client;
  const fid = `feat-${key}`;
  const cid = `col-${key}`;
  const defs = fields.map((f, i) => ({ id: `${key}-f${i}`, ...f }));
  sql
    .prepare(
      `INSERT INTO feats (id, kind, key, name, icon, folder_id, position, created_by)
       VALUES (?, 'adaptive', ?, ?, 'liste', NULL, ?, 'assistant')`,
    )
    .run(fid, key, name, 100 + n++);
  sql
    .prepare("INSERT INTO collections (id, feat_id, definition, updated_at) VALUES (?, ?, ?, ?)")
    .run(cid, fid, JSON.stringify({ fields: defs }), "2026-11-01T10:00:00Z");
  const ids: string[] = [];
  for (const r of records) {
    const id = `${key}-r${n++}`;
    const values = Object.fromEntries(
      Object.entries(r).map(([k, v]) => [defs.find((d) => d.name === k)?.id, v]),
    );
    sql
      .prepare(
        `INSERT INTO collection_records (id, collection_id, "values", created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, cid, JSON.stringify(values), `2026-11-01T10:00:0${n % 10}Z`, "2026-11-01T10:00:00Z");
    ids.push(id);
  }
  return ids;
}

function doc(ctx: Ctx, name: string, category: string, priv = false) {
  const id = `doc-${n++}`;
  ctx.db.$client
    .prepare(
      `INSERT INTO documents (id, name, category, private, file_path, page_count, size_bytes, sha256, updated_at)
       VALUES (?, ?, ?, ?, 'x.pdf', 1, 1, ?, '2026-11-01T10:00:00Z')`,
    )
    .run(id, name, category, priv ? 1 : 0, id);
  return id;
}

describe("Datenübernahme Umbau Nachtglas", () => {
  it("Kochbuch und Wochenplan werden Rezepte und Wochenplan, die Verknüpfung bleibt", async () => {
    const ctx = await testApp();
    const [pasta] = feat(
      ctx,
      "kochbuch",
      "Kochbuch",
      [
        { name: "Name", type: "text" },
        { name: "Portionen", type: "number" },
        { name: "Zeit gesamt", type: "duration" },
        { name: "Art", type: "select" },
        { name: "Zutaten", type: "longtext" },
        { name: "Quelle", type: "link" },
        { name: "Bewertung", type: "rating" },
        { name: "Anzahl gekocht", type: "number" },
      ],
      [
        {
          Name: "Erfundene Pasta",
          Portionen: 2,
          "Zeit gesamt": 25,
          Art: "Hauptgericht",
          Zutaten: "200 g Nudeln",
          Quelle: "https://kochen.example/pasta",
          Bewertung: 4,
          "Anzahl gekocht": 3,
        },
      ],
    );
    feat(
      ctx,
      "wochenplan",
      "Wochenplan",
      [
        { name: "Tag", type: "date" },
        { name: "Gericht", type: "text" },
        { name: "Rezept", type: "ref" },
        { name: "Gekocht", type: "boolean" },
        { name: "Rückmeldung", type: "longtext" },
      ],
      [
        {
          Tag: "2026-11-20",
          Gericht: "Pasta",
          Rezept: { kind: "record", id: pasta },
          Gekocht: true,
          Rückmeldung: "lecker",
        },
      ],
    );
    const s = migrateUmbau(ctx.services);
    expect([s.recipes, s.meals]).toEqual([1, 1]);
    const [r] = ctx.services.cookbook.recipes();
    expect(r).toMatchObject({
      name: "Erfundene Pasta",
      servings: 2,
      totalMinutes: 25,
      kind: "Hauptgericht",
      ingredients: "200 g Nudeln",
      sourceUrl: "https://kochen.example/pasta",
      rating: 4,
      cookedCount: 3,
    });
    const [m] = ctx.services.cookbook.meals("2026-11-20", "2026-11-20");
    expect(m).toMatchObject({ dish: "Pasta", recipeId: r?.id, cooked: true, feedback: "lecker" });
  });

  it("Feat „Notizen“ → je Eintrag eine Notiz; alle anderen Feats → Listen, erledigt aus Ja/Nein oder Status", async () => {
    const ctx = await testApp();
    feat(
      ctx,
      "notizen",
      "Notizen",
      [
        { name: "Titel", type: "text" },
        { name: "Notiz", type: "longtext" },
        { name: "Thema", type: "text" },
      ],
      [{ Titel: "Idee Balkon", Notiz: "Kräuter pflanzen", Thema: "Garten" }],
    );
    feat(
      ctx,
      "packen",
      "Packliste",
      [
        { name: "Ding", type: "text" },
        { name: "Eingepackt", type: "boolean" },
        { name: "Menge", type: "number" },
      ],
      [
        { Ding: "Zelt", Eingepackt: true },
        { Ding: "Socken", Menge: 3 },
      ],
    );
    feat(
      ctx,
      "geschenke",
      "Geschenkideen",
      [
        { name: "Idee", type: "text" },
        { name: "Preis ca.", type: "money" },
        { name: "Status", type: "select" },
      ],
      [
        { Idee: "Buch", "Preis ca.": 12.5, Status: "offen" },
        { Idee: "Tee", Status: "gekauft" },
      ],
    );
    const s = migrateUmbau(ctx.services);
    expect([s.notes, s.lists, s.listItems]).toEqual([1, 2, 4]);

    const notes = ctx.services.notes.all();
    const balkon = notes.find((x) => x.title === "Idee Balkon");
    expect(balkon?.body).toBe("Kräuter pflanzen\n\nThema: Garten");
    const lists = ctx.services.lists.all();
    const list = lists.find((l) => l.name === "Packliste");
    const items = ctx.services.lists.items(list?.id as string);
    expect(items.map((i) => [i.text, Boolean(i.doneAt)])).toEqual([
      ["Socken · Menge: 3", false],
      ["Zelt", true],
    ]);
    const gifts = lists.find((l) => l.name === "Geschenkideen");
    expect(
      ctx.services.lists.items(gifts?.id as string).map((i) => [i.text, Boolean(i.doneAt)]),
    ).toEqual([
      ["Buch · Preis ca.: 12,50 € · Status: offen", false],
      ["Tee · Status: gekauft", true],
    ]);
  });

  it("Dokumente: Bereich aus Art und Kategorie; über die Kategorie Gesperrtes bleibt einzeln gesperrt", async () => {
    const ctx = await testApp();
    setSetting(ctx.db, "documents", {
      ...getSetting(ctx.db, "documents"),
      privateCategories: ["gesundheit", "bank", "vertrag"],
    });
    const lohn = doc(ctx, "2026-03-01 Lohnabrechnung Erfundene GmbH – Max Muster", "sonstiges");
    const vertrag = doc(ctx, "2026-01-01 Vertrag Mobilfunk Beispiel", "vertrag");
    const steuer = doc(ctx, "Steuerkram", "steuer");
    const offen = doc(ctx, "Anleitung", "sonstiges");
    const s = migrateUmbau(ctx.services);
    expect(s.documents).toBe(4);
    const d = (id: string) => ctx.services.documents.get(id);
    expect(d(lohn).area).toBe("arbeit");
    expect([d(steuer).area, d(steuer).taxRelevant]).toEqual(["finanzen", true]);
    // Vertrag landet in Sonstiges, war aber über die Kategorie gesperrt: bleibt gesperrt
    expect([d(vertrag).area, d(vertrag).private]).toEqual(["sonstiges", true]);
    expect(d(offen).private).toBe(false);
    // Kein vorher gesperrtes Dokument ist danach lesbar, auch wenn die Kategorien-Sperre wegfällt
    setSetting(ctx.db, "documents", { ...getSetting(ctx.db, "documents"), privateCategories: [] });
    for (const id of [lohn, vertrag, steuer]) {
      expect(ctx.services.documents.isPrivate(id)).toBe(true);
    }
  });

  it("läuft nur einmal", async () => {
    const ctx = await testApp();
    feat(ctx, "filme", "Filme", [{ name: "Titel", type: "text" }], [{ Titel: "Erfundener Film" }]);
    expect(migrateUmbau(ctx.services).skipped).toBe(false);
    expect(migrateUmbau(ctx.services).skipped).toBe(true);
    expect(ctx.services.lists.all()).toHaveLength(1);
  });
});
