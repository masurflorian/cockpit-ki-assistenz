import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../db/index.js";
import { nowIso } from "../lib/time.js";
import { getSetting, MAX_RULES, setSetting } from "../settings.js";

export interface Rule {
  id: string;
  text: string;
  createdAt: string;
}

/**
 * Regeln, nach denen Frieda arbeitet. Tom sagt sie im Chat, Frieda speichert und ändert sie.
 * Die Datenbank ist die Quelle; zusätzlich entsteht `regeln.md` im Datenordner zum Nachlesen.
 */
export class RulesService {
  constructor(
    private readonly db: Db,
    private readonly dir: string | null,
  ) {}

  list(): Rule[] {
    return getSetting(this.db, "rules").items;
  }

  /** false, wenn es die Regel schon gibt (egal wie geschrieben) oder das Maximum erreicht ist */
  add(text: string): { ok: true; rule: Rule } | { ok: false; reason: string } {
    const clean = text.trim().replace(/\s+/g, " ");
    const items = this.list();
    if (items.some((r) => r.text.toLocaleLowerCase("de") === clean.toLocaleLowerCase("de")))
      return { ok: false, reason: "Diese Regel gibt es schon." };
    if (items.length >= MAX_RULES)
      return {
        ok: false,
        reason: `Es gibt schon ${MAX_RULES} Regeln. Tom soll dir sagen, welche wegfallen soll.`,
      };
    const rule = { id: randomUUID(), text: clean, createdAt: nowIso() };
    this.save([...items, rule]);
    return { ok: true, rule };
  }

  /** Entfernt die eine passende Regel (Teiltext); mehrere Treffer werden genannt, nichts entfernt */
  remove(part: string): { removed: Rule } | { reason: string; matches?: string[] } {
    const q = part.trim().toLocaleLowerCase("de");
    const items = this.list();
    const hits = items.filter((r) => r.text.toLocaleLowerCase("de").includes(q));
    if (hits.length === 0) return { reason: "Keine passende Regel gefunden." };
    if (hits.length > 1)
      return { reason: "Mehrere passen, frag Tom.", matches: hits.map((h) => h.text) };
    const hit = hits[0] as Rule;
    this.save(items.filter((r) => r.id !== hit.id));
    return { removed: hit };
  }

  private save(items: Rule[]): void {
    setSetting(this.db, "rules", { items });
    if (!this.dir) return;
    mkdirSync(this.dir, { recursive: true });
    const body = items.length > 0 ? items.map((r) => `- ${r.text}`).join("\n") : "(noch keine)";
    writeFileSync(
      join(this.dir, "regeln.md"),
      `# Regeln für Frieda\n\nVon Tom im Chat festgelegt; Frieda ändert sie auf Zuruf.\n\n${body}\n`,
    );
  }
}
