import type { KnowledgeGraph, KnowledgeNote } from "@cockpit/shared";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Kommt der Titel als eigenes Wort im Text vor? (Groß-/Kleinschreibung egal, mind. 3 Zeichen) */
function mentions(text: string, title: string): boolean {
  const t = title.trim();
  if (t.length < 3) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(t)}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** Aussagen einer Notiz als kurze Liste: Zeilen/Aufzählungspunkte, sonst Sätze. */
export function factsOf(body: string, max = 6): string[] {
  const lines = body
    .split("\n")
    .map((l) => l.replace(/^\s*([-*•]|\d+\.)\s+/, "").trim())
    .filter(Boolean);
  const parts = lines.length >= 2 ? lines : (lines[0] ?? "").split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.slice(0, max).map((f) => (f.length > 160 ? `${f.slice(0, 157)}…` : f));
}

/** Themen, Notizen und Verknüpfungen für die Graph-Ansicht (rein abgeleitet, nichts gespeichert). */
export function buildGraph(notes: KnowledgeNote[]): KnowledgeGraph {
  const counts = new Map<string, number>();
  for (const n of notes) counts.set(n.topic, (counts.get(n.topic) ?? 0) + 1);

  const edges: KnowledgeGraph["edges"] = [];
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const a = notes[i] as KnowledgeNote;
      const b = notes[j] as KnowledgeNote;
      if (mentions(a.bodyMd, b.title) || mentions(b.bodyMd, a.title)) {
        edges.push({ from: a.slug, to: b.slug });
      }
    }
  }
  return {
    topics: [...counts].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count),
    notes: notes.map((n) => ({
      slug: n.slug,
      title: n.title,
      topic: n.topic,
      updatedAt: n.updatedAt,
      facts: factsOf(n.bodyMd),
    })),
    edges,
  };
}
