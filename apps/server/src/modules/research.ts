import type { LanguageModel } from "ai";
import type { Db } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { todayIn } from "../lib/time.js";
import { parseWebUrl, WebFetchError } from "../lib/web-fetch.js";
import { getSetting, setSetting } from "../settings.js";
import type { KnowledgeService } from "./knowledge.js";
import type { Proposal, ProposalService } from "./proposals.js";
import {
  LIMITS,
  type ResearchDeps,
  ResearchError,
  type ResearchRequest,
  type ResearchResult,
  runResearch,
} from "./research-agent.js";
import { checkResearchText, researchNames } from "./research-privacy.js";

/** Inhalt eines Vorschlags `research`: der Auftrag steht wörtlich auf der Karte. */
export interface ResearchPayload extends ResearchRequest {
  /** Hat das Gespräch fremden Text (Mail, Dokument) gesehen? Dann warnt die Karte. */
  foreignText?: boolean;
}

/** Ergebnis im Vorschlag: läuft, fertig oder gescheitert. */
export type ResearchState =
  | { status: "running"; startedAt: string }
  | { status: "done"; result: ResearchResult; logId?: null }
  | { status: "error"; error: string };

/** Abgebrochene Läufe (z. B. nach Neustart des Servers) gelten nach so langer Zeit als gescheitert. */
const STALE_MS = 3 * 60_000;

/**
 * Recherche für die Assistentin: Vorschlag prüfen und anlegen, nach dem Klick im Hintergrund ausführen,
 * Ergebnis im Vorschlag ablegen. Ohne Klick läuft nie etwas.
 */
export class ResearchService {
  private runtime: { model: LanguageModel; modelName: string } | null = null;

  constructor(
    private readonly deps: {
      db: Db;
      proposals: ProposalService;
      knowledge: Pick<KnowledgeService, "list">;
      timeZone: string;
      braveKey: string | undefined;
      /** Für Tests: Nachbau von Brave und vom Seitenabruf */
      braveFetch?: typeof fetch;
      web?: ResearchDeps["web"];
      now?: () => Date;
    },
  ) {}

  setModel(model: LanguageModel | null, modelName: string) {
    this.runtime = model ? { model, modelName } : null;
  }

  /** Für die Anzeige in den Einstellungen */
  get searchConfigured(): boolean {
    return Boolean(this.deps.braveKey);
  }

  private month = () => todayIn(this.deps.timeZone, this.now()).slice(0, 7);

  /** Brave-Anfragen in diesem Monat und die harte Grenze */
  searchUsage(): { used: number; limit: number } {
    const u = getSetting(this.deps.db, "braveUsage");
    return { used: u.month === this.month() ? u.count : 0, limit: LIMITS.braveMonthly };
  }

  /** Zählt eine Anfrage vor dem Senden; ab der Grenze keine weitere Suche */
  private reserveSearch(): void {
    const { used, limit } = this.searchUsage();
    if (used >= limit) {
      throw new ResearchError(
        `Das Monatslimit für die Websuche (${limit} Anfragen) ist erreicht. Eine Seite per Link lesen geht weiter.`,
      );
    }
    setSetting(this.deps.db, "braveUsage", { month: this.month(), count: used + 1 });
  }

  private now = () => this.deps.now?.() ?? new Date();

  /** Prüft Auftrag und Adresse; wirft verständliche Fehler (400). */
  validate(req: ResearchRequest): void {
    const names = researchNames({ db: this.deps.db, knowledge: this.deps.knowledge });
    const ok = checkResearchText(req.auftrag, names);
    if (!ok.ok) throw new AppError(400, ok.reason);
    if (req.art === "seite" && !req.url) {
      throw new AppError(400, "Für „seite“ braucht es eine Adresse (url).");
    }
    if (req.art === "suche" && this.searchUsage().used >= LIMITS.braveMonthly) {
      throw new AppError(
        429,
        `Das Monatslimit für die Websuche (${LIMITS.braveMonthly} Anfragen) ist erreicht.`,
      );
    }
    if (req.art === "suche" && !this.deps.braveKey) {
      throw new AppError(
        400,
        "Websuche ist nicht eingerichtet (BRAVE_API_KEY fehlt). Eine Seite per Link lesen geht.",
      );
    }
    if (req.url) {
      try {
        parseWebUrl(req.url);
      } catch (e) {
        throw new AppError(400, e instanceof WebFetchError ? e.message : "Ungültige Adresse.");
      }
      // Die Adresse darf nichts Persönliches enthalten (sie geht an eine fremde Seite)
      const inUrl = checkResearchText(
        decodeURIComponentSafe(req.url).replace(/^https?:\/\/[^/]+/, ""),
        names,
      );
      if (!inUrl.ok)
        throw new AppError(400, `In der Adresse steckt etwas Persönliches. ${inUrl.reason}`);
    }
  }

  create(sessionId: string | null, req: ResearchRequest, foreignText: boolean): Proposal {
    this.validate(req);
    const payload: ResearchPayload = {
      auftrag: req.auftrag,
      art: req.art,
      ...(req.url ? { url: req.url } : {}),
      ...(foreignText ? { foreignText: true } : {}),
    };
    return this.deps.proposals.create("research", sessionId, payload as never);
  }

  /** Recherchen, die heute angenommen wurden (Tagesgrenze) */
  private todayCount(): number {
    const today = todayIn(this.deps.timeZone, this.now());
    return this.deps.proposals
      .list({ kind: "research" })
      .filter(
        (p) =>
          p.status === "accepted" &&
          p.decidedAt &&
          todayIn(this.deps.timeZone, new Date(p.decidedAt)) === today,
      ).length;
  }

  /**
   * Klick auf „Recherchieren“: markiert den Vorschlag als angenommen und startet den Lauf im Hintergrund.
   * Ein zweiter Klick liefert den bisherigen Stand und startet nichts neu.
   */
  accept(id: string): { status: "accepted"; result: ResearchState; repeated: boolean } {
    if (!this.runtime) throw new AppError(400, "Kein KI-Modell eingerichtet.");
    const existing = this.deps.proposals.get(id);
    if (existing.status === "open" && this.todayCount() >= LIMITS.perDay) {
      throw new AppError(
        429,
        `Heute sind schon ${LIMITS.perDay} Recherchen gelaufen. Morgen wieder.`,
      );
    }
    let started = false;
    const r = this.deps.proposals.accept(id, (p) => {
      this.validate(p.payload as unknown as ResearchRequest); // Namen oder Einstellungen können sich geändert haben
      started = true;
      return { status: "running", startedAt: this.now().toISOString() } satisfies ResearchState;
    });
    if (started) void this.run(id, r.proposal.payload as unknown as ResearchRequest);
    return { status: "accepted", result: this.state(r.proposal), repeated: r.repeated };
  }

  /** Aktueller Zustand eines Vorschlags; ein hängender Lauf zählt nach 3 Minuten als gescheitert. */
  state(p: Proposal): ResearchState {
    const r = (p.result ?? {
      status: "running",
      startedAt: p.decidedAt ?? p.createdAt,
    }) as ResearchState;
    if (
      r.status === "running" &&
      this.now().getTime() - new Date(r.startedAt).getTime() > STALE_MS
    ) {
      return { status: "error", error: "Die Recherche wurde abgebrochen." };
    }
    return r;
  }

  private async run(id: string, req: ResearchRequest): Promise<void> {
    const runtime = this.runtime;
    let state: ResearchState;
    try {
      if (!runtime) throw new ResearchError("Kein KI-Modell eingerichtet.");
      const result = await runResearch(
        {
          db: this.deps.db,
          model: runtime.model,
          modelName: runtime.modelName,
          names: researchNames({ db: this.deps.db, knowledge: this.deps.knowledge }),
          braveKey: this.deps.braveKey,
          beforeSearch: () => this.reserveSearch(),
          ...(this.deps.braveFetch ? { braveFetch: this.deps.braveFetch } : {}),
          ...(this.deps.web ? { web: this.deps.web } : {}),
          now: this.now,
        },
        req,
      );
      state = { status: "done", result };
    } catch (e) {
      if (!(e instanceof ResearchError)) console.error("Recherche-Fehler:", e);
      state = {
        status: "error",
        error: e instanceof ResearchError ? e.message : "Die Recherche ist fehlgeschlagen.",
      };
    }
    this.deps.proposals.setResult(id, state as never);
  }
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
