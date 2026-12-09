import type { UsageSummary } from "@cockpit/shared";
import type { Db } from "../db/index.js";
import { chatUsage } from "../db/schema.js";
import { todayIn } from "../lib/time.js";
import { newId } from "../lib/tx.js";

/** Das Nötige aus einem Modellschritt (AI SDK `StepResult`), lose typisiert. */
interface StepLike {
  usage?: { inputTokens?: number | undefined; outputTokens?: number | undefined };
  providerMetadata?: Record<string, Record<string, unknown>> | undefined;
}

/** Kosten laut OpenRouter (`usage: { include: true }`); null, wenn der Anbieter keine liefert. */
function stepCost(step: StepLike): number | null {
  const usage = step.providerMetadata?.openrouter?.usage as { cost?: unknown } | undefined;
  return typeof usage?.cost === "number" ? usage.cost : null;
}

/** Eine Chat-Anfrage kann mehrere Modellschritte haben (Tool-Aufrufe); alles zu einer Zeile summieren. */
export function recordUsage(
  db: Db,
  input: { sessionId: string; model: string; steps: StepLike[] },
): void {
  const costs = input.steps.map(stepCost);
  const known = costs.filter((c): c is number => c !== null);
  db.insert(chatUsage)
    .values({
      id: newId(),
      sessionId: input.sessionId,
      model: input.model,
      inputTokens: input.steps.reduce((n, s) => n + (s.usage?.inputTokens ?? 0), 0),
      outputTokens: input.steps.reduce((n, s) => n + (s.usage?.outputTokens ?? 0), 0),
      costUsd: known.length > 0 ? known.reduce((a, b) => a + b, 0) : null,
    })
    .run();
}

const empty = () => ({ requests: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, costMissing: 0 });

/** Auswertung heute / dieser Monat / gesamt (Kalendertage in der Zeitzone der App). */
export function usageSummary(db: Db, timeZone: string, now = new Date()): UsageSummary {
  const today = todayIn(timeZone, now);
  const month = today.slice(0, 7);
  const out: UsageSummary = { today: empty(), month: empty(), total: empty() };
  for (const row of db.select().from(chatUsage).all()) {
    const day = todayIn(timeZone, new Date(row.createdAt));
    const buckets = [
      out.total,
      ...(day.startsWith(month) ? [out.month] : []),
      ...(day === today ? [out.today] : []),
    ];
    for (const b of buckets) {
      b.requests += 1;
      b.inputTokens += row.inputTokens;
      b.outputTokens += row.outputTokens;
      if (row.costUsd === null) b.costMissing += 1;
      else b.costUsd += row.costUsd;
    }
  }
  return out;
}
