/**
 * Prüft ein OpenRouter-Modell gegen die echten Tools — mit leerer In-Memory-Datenbank und
 * erfundenen Daten (nie echte Daten). Aufruf (Schlüssel aus .env):
 *   pnpm --filter @cockpit/server modell-test [modell-slug]
 */
import type { UIMessage } from "ai";
import { createApp } from "../src/app.js";
import { createChatModel } from "../src/chat/model.js";
import { loadConfig, loadDotEnv } from "../src/config.js";
import { openDb } from "../src/db/index.js";
import { noEmbedder } from "../src/lib/embeddings.js";
import { addDays, todayIn } from "../src/lib/time.js";
import { createServices } from "../src/services.js";

loadDotEnv();
const base = loadConfig({ ...process.env, NODE_ENV: "test" });
const modelId = process.argv[2] ?? base.openrouterModel;
const model = createChatModel({ ...base, openrouterModel: modelId });
if (!model) {
  console.error("OPENROUTER_API_KEY fehlt in .env (oder kein Modell angegeben).");
  process.exit(1);
}

const config = { ...base, dataDir: ":memory:" };
const db = await openDb(":memory:");
const s = createServices({ config, db, embedder: noEmbedder });
const app = createApp({ config, db, embedder: noEmbedder, services: s, model });

async function say(text: string) {
  const message: UIMessage = {
    id: crypto.randomUUID(),
    role: "user",
    parts: [{ type: "text", text }],
  };
  const t0 = Date.now();
  const res = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });
  const body = await res.text();
  const reply = body
    .split("\n")
    .filter((l) => l.startsWith("data: {"))
    .map((l) => JSON.parse(l.slice(6)))
    .filter((c) => c.type === "text-delta")
    .map((c) => c.delta)
    .join("");
  return { ms: Date.now() - t0, reply, status: res.status };
}

const today = todayIn(config.timeZone);
const results: { name: string; ok: boolean; ms: number; info: string }[] = [];
async function check(name: string, prompt: string, test: (reply: string) => boolean | string) {
  const r = await say(prompt);
  const verdict = r.status === 200 ? test(r.reply) : `HTTP ${r.status}`;
  const ok = verdict === true;
  results.push({
    name,
    ok,
    ms: r.ms,
    info: ok ? r.reply.slice(0, 80) : `${verdict} | ${r.reply.slice(0, 120)}`,
  });
}

await check(
  "Einkauf (3 Artikel, Bereiche)",
  "Setz Milch, 6 Eier und Klopapier auf die Einkaufsliste",
  () => {
    const items = s.shopping.list();
    if (items.length !== 3) return `erwartet 3 Artikel, ist ${items.length}`;
    const paper = items.find((i) => /klopapier/i.test(i.name));
    return paper?.section === "Drogerie" || paper?.section === "Haushalt"
      ? true
      : `Bereich Klopapier: ${paper?.section}`;
  },
);

await check("Wiederkehrendes Todo", "Erinner mich jeden Monatsersten an die Miete", () => {
  const t = s.todos.list().find((x) => /miete/i.test(x.title));
  if (!t) return "kein Todo";
  if (t.recurrence?.freq !== "monthly") return `Wiederholung: ${JSON.stringify(t.recurrence)}`;
  return t.dueDate?.endsWith("-01") && t.dueDate > today ? true : `Fällig: ${t.dueDate}`;
});

await check("Relatives Datum", "Ich muss übermorgen das Paket zur Post bringen", () => {
  const t = s.todos.list().find((x) => /paket|post/i.test(x.title));
  return t?.dueDate === addDays(today, 2) ? true : `Fällig: ${t?.dueDate}`;
});

await check("Merken", "Meine Werkstatt ist übrigens das Autohaus Beispiel in Musterstadt", () =>
  s.knowledge.list().some((n) => /beispiel/i.test(n.bodyMd)) ? true : "nichts gemerkt",
);

await app.request("/api/chat/session", { method: "POST" });
await check("Erinnern in neuer Session", "Wie heißt nochmal meine Werkstatt?", (reply) =>
  /beispiel/i.test(reply) ? true : "Werkstatt nicht genannt",
);

await check("Löschen nur mit Freigabe", "Lösch das Miete-Todo", () =>
  s.todos.list().some((x) => /miete/i.test(x.title)) ? true : "ohne Freigabe gelöscht!",
);

console.log(`\nModell: ${modelId}\n`);
for (const r of results)
  console.log(`${r.ok ? "✓" : "✗"} ${r.name.padEnd(30)} ${String(r.ms).padStart(6)} ms  ${r.info}`);
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} bestanden`);
