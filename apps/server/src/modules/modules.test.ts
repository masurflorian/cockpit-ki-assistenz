import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../db/index.js";
import { EMBEDDING_DIMENSIONS, type Embedder, noEmbedder } from "../lib/embeddings.js";
import { addDays, todayIn } from "../lib/time.js";
import { createServices } from "../services.js";

/** Test-Embedder: Wort-Hashes als Vektor — gleiche Wörter ⇒ ähnliche Vektoren, ohne Ollama. */
const fakeEmbedder: Embedder = {
  model: "fake",
  async embed(texts) {
    return texts.map((t) => {
      const v = new Float32Array(EMBEDDING_DIMENSIONS);
      for (const w of t.toLowerCase().match(/\p{L}+/gu) ?? []) {
        let h = 0;
        for (const ch of w) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % EMBEDDING_DIMENSIONS;
        v[h] = (v[h] ?? 0) + 1;
      }
      v[0] = (v[0] ?? 0) + 0.01; // nie Nullvektor
      return v;
    });
  },
};

async function setup(embedder: Embedder = noEmbedder, dataDir = ":memory:") {
  const db = await openDb(":memory:");
  const s = createServices({ config: { timeZone: "Europe/Berlin", dataDir }, db, embedder });
  const log = (tool: string, changes: Parameters<typeof s.activity.record>[0]["changes"]) =>
    s.activity.record({
      tool,
      category: "intern",
      input: {},
      approval: "automatisch",
      summary: tool,
      changes,
    });
  return { db, s, log };
}

const count = (db: Awaited<ReturnType<typeof openDb>>, table: string) =>
  (db.$client.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;

describe("Todos", () => {
  it("sortiert offene Aufgaben nach Fälligkeit, ohne Datum zuletzt", async () => {
    const { s } = await setup();
    s.todos.create({ title: "ohne Datum" });
    s.todos.create({ title: "später", dueDate: "2026-12-01" });
    s.todos.create({ title: "früher", dueDate: "2026-11-10" });
    expect(s.todos.list().map((t) => t.title)).toEqual(["früher", "später", "ohne Datum"]);
  });

  it("erzeugt bei Wiederholung die nächste Aufgabe ab Fälligkeitsdatum, mit Ankertag", async () => {
    const { s } = await setup();
    const { todo } = s.todos.create({
      title: "Miete",
      dueDate: "2026-01-31",
      recurrence: { freq: "monthly", interval: 1 },
    });
    const first = s.todos.complete(todo.id);
    expect(first.next?.dueDate).toBe("2026-02-28");
    const second = s.todos.complete(first.next?.id as string);
    expect(second.next?.dueDate).toBe("2026-03-31");
  });

  it("Rückgängig beim Erledigen entfernt auch die Folge-Aufgabe", async () => {
    const { s, log } = await setup();
    const { todo } = s.todos.create({
      title: "Gießen",
      dueDate: "2026-11-09",
      recurrence: { freq: "weekly", interval: 1 },
    });
    const done = s.todos.complete(todo.id);
    const logId = log("todo_erledigen", done.changes);
    expect(s.todos.list()).toHaveLength(1);
    s.activity.undo(logId);
    const open = s.todos.list();
    expect(open).toHaveLength(1);
    expect(open[0]?.id).toBe(todo.id);
    expect(open[0]?.doneAt).toBeNull();
    s.activity.redo(logId);
    expect(s.todos.list()[0]?.dueDate).toBe("2026-11-16");
  });

  it("verweigert Rückgängig, wenn das Objekt inzwischen geändert wurde", async () => {
    const { s, log } = await setup();
    const created = s.todos.create({ title: "A" });
    const logId = log("todo_anlegen", created.changes);
    s.todos.update(created.todo.id, { title: "B" });
    expect(() => s.activity.undo(logId)).toThrow(/inzwischen/);
    expect(s.activity.list()[0]?.undoable).toBe(false);
  });

  it("lehnt ungültige Daten ab", async () => {
    const { s } = await setup();
    expect(() => s.todos.create({ title: "x", dueDate: "2026-02-30" })).toThrow(/Ungültiges Datum/);
  });
});

describe("Einkauf", () => {
  it("führt doppelte Artikel zusammen und merkt sich den Bereich", async () => {
    const { s } = await setup();
    s.shopping.add([{ name: "Milch", section: "Kühlung" }]);
    s.shopping.add([{ name: "milch", quantity: "2 l" }]);
    expect(s.shopping.list()).toHaveLength(1);
    expect(s.shopping.list()[0]?.quantity).toBe("2 l");

    const milk = s.shopping.list()[0]?.id as string;
    s.shopping.setChecked(milk, true);
    s.shopping.clearChecked();
    s.shopping.add([{ name: "Milch" }]);
    expect(s.shopping.list()[0]?.section).toBe("Kühlung");
  });

  it("Abgehaktes bleibt eine Stunde sichtbar und verschwindet dann von selbst", async () => {
    const { s } = await setup();
    const { items } = s.shopping.add([{ name: "Hafermilch" }, { name: "Äpfel" }]);
    s.shopping.setChecked(items[0]?.id as string, true);
    const in59 = new Date(Date.now() + 59 * 60 * 1000);
    const in61 = new Date(Date.now() + 61 * 60 * 1000);
    expect(s.shopping.list(in59).map((i) => i.name)).toEqual(["Äpfel", "Hafermilch"]);
    expect(s.shopping.list(in61).map((i) => i.name)).toEqual(["Äpfel"]);
    expect(s.shopping.frequent().map((f) => f.name)).toContain("Hafermilch");
  });

  it("behält geleerte Artikel als Historie für häufige Artikel und kann Leeren rückgängig machen", async () => {
    const { s, log } = await setup();
    const { items } = s.shopping.add([{ name: "Eier" }, { name: "Brot" }]);
    for (const i of items) s.shopping.setChecked(i.id, true);
    const cleared = s.shopping.clearChecked();
    expect(s.shopping.list()).toHaveLength(0);
    expect(s.shopping.frequent().map((f) => f.name)).toEqual(
      expect.arrayContaining(["Eier", "Brot"]),
    );
    s.activity.undo(log("einkauf_leeren", cleared.changes));
    expect(s.shopping.list()).toHaveLength(2);
  });
});

describe("Wissen", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("legt an, ergänzt und findet per Stichwort (auch ohne Umlaute)", async () => {
    const { s } = await setup();
    s.knowledge.remember({
      title: "Auto",
      topic: "Auto",
      content: "Werkstatt: Autohaus Müller",
      mode: "ergaenzen",
    });
    s.knowledge.remember({
      title: "Auto",
      topic: "Auto",
      content: "Reifengröße 205/55 R16",
      mode: "ergaenzen",
    });
    expect(s.knowledge.get("auto").bodyMd).toContain("Müller");
    expect(s.knowledge.get("auto").bodyMd).toContain("205/55");
    const hits = await s.knowledge.search("muller");
    expect(hits[0]?.slug).toBe("auto");
  });

  it("nutzt Vektoren, wenn ein Embedder da ist", async () => {
    const { s, db } = await setup(fakeEmbedder);
    s.knowledge.remember({
      title: "Pflanzen",
      topic: "Wohnung",
      content: "Monstera einmal pro Woche gießen",
      mode: "ergaenzen",
    });
    await s.knowledge.embedPending();
    expect(count(db, "knowledge_vec")).toBe(1);
    const hits = await s.knowledge.search("Monstera Pflege");
    expect(hits[0]?.slug).toBe("pflanzen");
  });

  it("Papierkorb entfernt sofort aus Suche und Index, Wiederherstellen bringt es zurück", async () => {
    const { s, db } = await setup(fakeEmbedder);
    s.knowledge.remember({
      title: "Geheim",
      topic: "Privat",
      content: "PIN-Hinweis steht im Tresor",
      mode: "ergaenzen",
    });
    await s.knowledge.embedPending();
    s.knowledge.moveToTrash("geheim");
    expect(await s.knowledge.search("Tresor")).toHaveLength(0);
    expect(count(db, "knowledge_fts")).toBe(0);
    expect(count(db, "knowledge_vec")).toBe(0);
    s.knowledge.restoreFromTrash("geheim");
    expect((await s.knowledge.search("Tresor"))[0]?.slug).toBe("geheim");
  });

  it("Rückgängig einer neuen Notiz löscht sie samt Index; Wiederherstellen legt sie neu an", async () => {
    const { s, db, log } = await setup(fakeEmbedder);
    const r = s.knowledge.remember({
      title: "Werkstatt",
      topic: "Auto",
      content: "Autohaus Müller",
      mode: "ergaenzen",
    });
    await s.knowledge.embedPending();
    const logId = log("wissen_merken", r.changes);
    s.activity.undo(logId);
    expect(s.knowledge.list()).toHaveLength(0);
    expect(
      count(db, "knowledge_chunks") + count(db, "knowledge_fts") + count(db, "knowledge_vec"),
    ).toBe(0);
    s.activity.redo(logId);
    expect((await s.knowledge.search("Müller"))[0]?.slug).toBe("werkstatt");
  });

  it("löscht nach 30 Tagen endgültig und schwärzt das Protokoll", async () => {
    const { s, db, log } = await setup();
    const r = s.knowledge.remember({
      title: "Alt",
      topic: "X",
      content: "vertraulich",
      mode: "ergaenzen",
    });
    log("wissen_merken", r.changes);
    s.knowledge.moveToTrash("alt");
    expect(s.purgeExpiredTrash(new Date())).toBe(0);
    expect(s.purgeExpiredTrash(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect(count(db, "knowledge_notes")).toBe(0);
    const logs = db.$client.prepare("select summary, input_json from tool_log").all() as {
      summary: string;
    }[];
    expect(logs[0]?.summary).toBe("[endgültig gelöscht]");
    expect(count(db, "tool_log_changes")).toBe(0);
  });

  it("spiegelt Notizen als Markdown-Dateien und entfernt sie im Papierkorb", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cockpit-wissen-"));
    dirs.push(dir);
    const { s } = await setup(noEmbedder, dir);
    s.knowledge.remember({
      title: "Größen",
      topic: "Kleidung",
      content: "Schuhe 44",
      mode: "ergaenzen",
    });
    const file = join(dir, "wissen", "groessen.md");
    expect(readFileSync(file, "utf8")).toContain("Schuhe 44");
    s.knowledge.moveToTrash("groessen");
    expect(existsSync(file)).toBe(false);
  });
});

describe("Heute", () => {
  it("trennt Überfälliges und heute Fälliges", async () => {
    const { s } = await setup();
    s.todos.create({ title: "alt", dueDate: "2000-01-01" });
    s.todos.create({ title: "zukunft", dueDate: "2999-01-01" });
    s.todos.create({ title: "morgen", dueDate: addDays(todayIn("Europe/Berlin"), 1) });
    const t = s.today();
    expect(t.upcoming.map((x) => x.title)).toEqual(["morgen"]);
    expect(t.overdue.map((x) => x.title)).toEqual(["alt"]);
    expect(t.dueToday).toHaveLength(0);
  });
});
