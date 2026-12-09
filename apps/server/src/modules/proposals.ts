import { eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { chatProposals } from "../db/schema.js";
import { AppError, notFound } from "../lib/errors.js";
import { newId } from "../lib/tx.js";

export const PROPOSAL_KINDS = ["knowledge", "research", "recipe", "shopping"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

/** Vorschläge verfallen nach 7 Tagen (Annehmen liefert dann 410). */
export const PROPOSAL_DAYS = 7;

export interface Proposal {
  id: string;
  kind: ProposalKind;
  sessionId: string | null;
  payload: Record<string, unknown>;
  status: "open" | "accepted" | "declined";
  result: Record<string, unknown> | null;
  createdAt: string;
  decidedAt: string | null;
  /** Offen, aber älter als 7 Tage */
  expired: boolean;
}

type Row = typeof chatProposals.$inferSelect;

/**
 * Vorschläge der Assistentin: Sie erscheinen als Karte im Chat und ändern erst etwas, wenn man sie annimmt.
 * Der Klick ist die Freigabe.
 */
export class ProposalService {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private toProposal(r: Row): Proposal {
    const age = this.now().getTime() - new Date(r.createdAt).getTime();
    return {
      id: r.id,
      kind: r.kind as ProposalKind,
      sessionId: r.sessionId,
      payload: JSON.parse(r.payload),
      status: r.status,
      result: r.result ? JSON.parse(r.result) : null,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
      expired:
        r.status === "open" &&
        age > (r.kind === "knowledge" ? 86_400_000 : PROPOSAL_DAYS * 86_400_000),
    };
  }

  create(kind: ProposalKind, sessionId: string | null, payload: Record<string, unknown>): Proposal {
    const id = newId();
    this.db
      .insert(chatProposals)
      .values({
        id,
        kind,
        sessionId,
        payload: JSON.stringify(payload),
        status: "open",
        createdAt: this.now().toISOString(),
      })
      .run();
    return this.get(id);
  }

  get(id: string): Proposal {
    const r = this.db.select().from(chatProposals).where(eq(chatProposals.id, id)).get();
    if (!r) throw notFound("Vorschlag");
    return this.toProposal(r);
  }

  /** Inhalt ändern (Vorschlag bearbeiten), nur solange er offen ist. */
  updatePayload(id: string, payload: Record<string, unknown>): Proposal {
    const p = this.get(id);
    this.requireOpen(p);
    this.db
      .update(chatProposals)
      .set({ payload: JSON.stringify(payload) })
      .where(eq(chatProposals.id, id))
      .run();
    return this.get(id);
  }

  list(opts: { kind?: ProposalKind; status?: Proposal["status"] } = {}): Proposal[] {
    return this.db
      .select()
      .from(chatProposals)
      .all()
      .map((r) => this.toProposal(r))
      .filter((p) => (opts.kind ? p.kind === opts.kind : true))
      .filter((p) => (opts.status ? p.status === opts.status && !p.expired : true))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  private requireOpen(p: Proposal) {
    if (p.status === "declined") throw new AppError(409, "Der Vorschlag wurde abgelehnt.");
    if (p.status === "accepted") throw new AppError(409, "Der Vorschlag ist schon angenommen.");
    if (p.expired) throw new AppError(410, "Der Vorschlag ist abgelaufen. Frag noch einmal.");
  }

  /**
   * Annehmen: führt `apply` genau einmal aus. Ein zweites Annehmen liefert das gespeicherte Ergebnis
   * (`repeated: true`) und ändert nichts.
   */
  accept<T extends Record<string, unknown>>(
    id: string,
    apply: (p: Proposal) => T,
  ): { proposal: Proposal; result: T; repeated: boolean } {
    const p = this.get(id);
    if (p.status === "accepted") {
      return { proposal: p, result: (p.result ?? {}) as T, repeated: true };
    }
    this.requireOpen(p);
    const result = apply(p);
    this.db
      .update(chatProposals)
      .set({
        status: "accepted",
        result: JSON.stringify(result),
        decidedAt: this.now().toISOString(),
      })
      .where(eq(chatProposals.id, id))
      .run();
    return { proposal: this.get(id), result, repeated: false };
  }

  /** Ergebnis nachtragen (Recherche läuft im Hintergrund, nachdem sie angenommen wurde). */
  setResult(id: string, result: Record<string, unknown>): void {
    this.db
      .update(chatProposals)
      .set({ result: JSON.stringify(result) })
      .where(eq(chatProposals.id, id))
      .run();
  }

  decline(id: string): Proposal {
    const p = this.get(id);
    if (p.status === "declined") return p;
    if (p.status === "accepted") throw new AppError(409, "Der Vorschlag ist schon angenommen.");
    this.db
      .update(chatProposals)
      .set({ status: "declined", decidedAt: this.now().toISOString() })
      .where(eq(chatProposals.id, id))
      .run();
    return this.get(id);
  }

  /** Alle offenen Vorschläge einer Art ablehnen (z. B. ein neuer Home-Vorschlag ersetzt den alten). */
  declineOpen(kind: ProposalKind): void {
    for (const p of this.list({ kind, status: "open" })) this.decline(p.id);
  }
}
