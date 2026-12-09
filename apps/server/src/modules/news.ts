import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NEWS_TOPICS, type NewsItem, type NewsRubric } from "@cockpit/shared";
import { desc, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { newsItems, newsSaved } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { getSetting } from "../settings.js";

/**
 * Nachrichten von der tagesschau (inoffizielle, offene Schnittstelle, privat genutzt): alle 30 Minuten Startseite, vier
 * Ressorts und das gewählte Bundesland, also höchstens sechs Abrufe je Lauf (rund 12 pro Stunde, erlaubt sind 60).
 * Fremder Text: für Frieda nur auf Bitte, mit Fremdtext-Schutz wie Mails.
 */

const API = "https://www.tagesschau.de/api2u";
const USER_AGENT = "Cockpit/1.0 (privates Dashboard, 1 Abruf je 30 Minuten)";
const RESSORTS = ["inland", "ausland", "wirtschaft", "wissen"] as const;
const KEEP_DAYS = 3;
const MIN_GAP_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 4 * 3600_000;
const PAGE = 40;

const Variant = z.record(z.string(), z.string().nullish());
const Raw = z.object({
  sophoraId: z.string().min(1),
  title: z.string().min(1),
  firstSentence: z.string().nullish(),
  topline: z.string().nullish(),
  date: z.string().nullish(),
  shareURL: z.string().nullish(),
  ressort: z.string().nullish(),
  type: z.string().nullish(),
  breakingNews: z.boolean().nullish(),
  teaserImage: z.object({ imageVariants: Variant.nullish() }).nullish(),
});
type RawItem = z.infer<typeof Raw>;

const https = (u: string | null | undefined) => (u && /^https:\/\//i.test(u) ? u : null);
const clean = (s: string | null | undefined, max: number) =>
  (s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** Tolerant lesen: kaputte Einträge fallen einzeln weg, die Antwort bleibt brauchbar */
export function parseNews(json: unknown): RawItem[] {
  const list = (json as { news?: unknown } | null)?.news;
  if (!Array.isArray(list)) return [];
  const out: RawItem[] = [];
  for (const e of list) {
    const r = Raw.safeParse(e);
    if (!r.success) continue;
    const it = r.data;
    // Sport, Videos und Einträge ohne Artikel-Link bleiben draußen
    if (it.type === "video" || it.ressort === "sport" || it.ressort === "video") continue;
    if (!https(it.shareURL) || !it.date || Number.isNaN(Date.parse(it.date))) continue;
    out.push(it);
  }
  return out;
}

const imageOf = (it: RawItem) => {
  const v = it.teaserImage?.imageVariants ?? {};
  return https(v["16x9-256"] ?? v["16x9-384"] ?? v["1x1-144"] ?? null);
};
const fileOf = (id: string) => `${createHash("sha256").update(id).digest("hex").slice(0, 24)}.jpg`;

type Row = typeof newsItems.$inferSelect;

export class NewsService {
  private running: Promise<number> | null = null;
  private lastTry = 0;
  private failures = 0;
  lastError: string | null = null;
  lastOkAt: string | null = null;

  constructor(
    private readonly db: Db,
    /** Ordner für Bilder; null (Tests): keine Bilder */
    private readonly imageDir: string | null,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async getJson(path: string): Promise<unknown> {
    const res = await this.fetcher(`${API}/${path}`, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`tagesschau antwortet mit ${res.status}`);
    return res.json();
  }

  /**
   * Alles Neue holen. Ohne `force` höchstens alle 5 Minuten und nach Fehlern mit wachsender Pause (bis 4 Stunden).
   * Gibt die Zahl der verarbeiteten Meldungen zurück.
   */
  refresh(opts: { force?: boolean; now?: number } = {}): Promise<number> {
    if (this.running) return this.running;
    const now = opts.now ?? Date.now();
    const wait = this.failures
      ? Math.min(MIN_GAP_MS * 2 ** this.failures, MAX_BACKOFF_MS)
      : MIN_GAP_MS;
    if (now - this.lastTry < wait) return Promise.resolve(0);
    this.lastTry = now;
    this.running = this.run(now).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(now: number): Promise<number> {
    const settings = getSetting(this.db, "news");
    const jobs: { path: string; kind: "home" | "ressort" | "region"; key: string }[] = [
      { path: "homepage/", kind: "home", key: "" },
      ...RESSORTS.filter((r) => settings.topics.includes(r)).map((r) => ({
        path: `news/?ressort=${r}`,
        kind: "ressort" as const,
        key: r,
      })),
    ];
    if (settings.region && settings.topics.includes("regional"))
      jobs.push({
        path: `news/?regions=${settings.region}`,
        kind: "region",
        key: String(settings.region),
      });
    let count = 0;
    let failed: string | null = null;
    for (const job of jobs) {
      try {
        const items = parseNews(await this.getJson(job.path)).slice(0, PAGE);
        await this.store(items, job.kind, job.kind === "region" ? Number(job.key) : null, now);
        count += items.length;
      } catch (e) {
        failed = e instanceof Error ? e.message : "Abruf fehlgeschlagen";
      }
    }
    if (failed && count === 0) {
      this.failures = Math.min(this.failures + 1, 6);
      this.lastError = failed;
      throw new Error(failed);
    }
    this.failures = 0;
    this.lastError = failed;
    this.lastOkAt = new Date(now).toISOString();
    await this.prune(now);
    return count;
  }

  private async store(
    items: RawItem[],
    kind: "home" | "ressort" | "region",
    region: number | null,
    now: number,
  ) {
    if (kind === "home") this.db.update(newsItems).set({ homeRank: null }).run();
    const known = new Map(
      this.db
        .select()
        .from(newsItems)
        .where(
          inArray(
            newsItems.id,
            items.map((i) => i.sophoraId),
          ),
        )
        .all()
        .map((r) => [r.id, r]),
    );
    let rank = 0;
    for (const it of items) {
      const old = known.get(it.sophoraId);
      const imageUrl = imageOf(it);
      const imageFile = old?.imageUrl === imageUrl ? (old?.imageFile ?? null) : null;
      const row: Row = {
        id: it.sophoraId,
        title: clean(it.title, 200),
        teaser: clean(it.firstSentence, 400),
        topline: clean(it.topline, 80) || null,
        date: new Date(it.date ?? now).toISOString(),
        url: https(it.shareURL) ?? "",
        ressort: clean(it.ressort, 30) || "inland",
        region: region ?? old?.region ?? null,
        homeRank: kind === "home" ? rank++ : (old?.homeRank ?? null),
        breaking: Boolean(it.breakingNews),
        imageUrl,
        imageFile,
        fetchedAt: new Date(now).toISOString(),
      };
      this.db
        .insert(newsItems)
        .values(row)
        .onConflictDoUpdate({ target: newsItems.id, set: row })
        .run();
      if (!imageFile && imageUrl) await this.cacheImage(it.sophoraId, imageUrl);
    }
  }

  /** Bild einmal laden und lokal ablegen (kein Mitladen von tagesschau.de bei jedem Öffnen) */
  private async cacheImage(id: string, url: string) {
    if (!this.imageDir) return;
    try {
      const res = await this.fetcher(url, {
        headers: { "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.startsWith("image/")) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0 || buf.length > 2_000_000) return;
      await mkdir(this.imageDir, { recursive: true });
      const file = fileOf(id);
      await writeFile(join(this.imageDir, file), buf);
      await writeFile(join(this.imageDir, `${file}.type`), type);
      this.db.update(newsItems).set({ imageFile: file }).where(eq(newsItems.id, id)).run();
    } catch {
      // Bild fehlt, die Meldung bleibt
    }
  }

  private async prune(now: number) {
    const cutoff = new Date(now - KEEP_DAYS * 86_400_000).toISOString();
    const saved = new Set(
      this.db
        .select({ id: newsSaved.id })
        .from(newsSaved)
        .all()
        .map((r) => r.id),
    );
    const old = this.db.select().from(newsItems).where(lt(newsItems.date, cutoff)).all();
    for (const r of old) {
      if (saved.has(r.id)) continue;
      this.db.delete(newsItems).where(eq(newsItems.id, r.id)).run();
      if (this.imageDir && r.imageFile) {
        await rm(join(this.imageDir, r.imageFile), { force: true });
        await rm(join(this.imageDir, `${r.imageFile}.type`), { force: true });
      }
    }
  }

  private toItem(r: Row, saved: Set<string>): NewsItem {
    return {
      id: r.id,
      title: r.title,
      teaser: r.teaser,
      topline: r.topline,
      date: r.date,
      url: r.url,
      ressort: r.ressort,
      breaking: r.breaking,
      image: r.imageFile ? `/api/nachrichten/bild/${encodeURIComponent(r.id)}` : null,
      saved: saved.has(r.id),
    };
  }

  private savedIds(): Set<string> {
    return new Set(
      this.db
        .select({ id: newsSaved.id })
        .from(newsSaved)
        .all()
        .map((r) => r.id),
    );
  }

  /** Meldungen einer Rubrik, neueste zuerst. „wichtig“ folgt der Reihenfolge der Startseite. */
  list(rubric: NewsRubric, limit = 40): NewsItem[] {
    const saved = this.savedIds();
    const s = getSetting(this.db, "news");
    if (rubric === "gemerkt") {
      return this.db
        .select()
        .from(newsSaved)
        .orderBy(desc(newsSaved.savedAt))
        .all()
        .slice(0, limit)
        .map((r) => ({ ...(JSON.parse(r.itemJson) as NewsItem), saved: true }));
    }
    const all = this.db.select().from(newsItems).orderBy(desc(newsItems.date)).all();
    let rows: Row[];
    if (rubric === "wichtig") {
      rows = all
        .filter((r) => r.homeRank !== null)
        .sort((a, b) => (a.homeRank ?? 0) - (b.homeRank ?? 0));
      // Nur Themen, die Tom gewählt hat (Regional gehört nicht zur Startseite)
      rows = rows.filter((r) =>
        (NEWS_TOPICS as readonly string[]).includes(r.ressort)
          ? s.topics.includes(r.ressort as (typeof NEWS_TOPICS)[number])
          : true,
      );
    } else if (rubric === "regional") {
      rows = s.region ? all.filter((r) => r.region === s.region) : [];
    } else {
      rows = all.filter((r) => r.ressort === rubric);
    }
    return rows.slice(0, limit).map((r) => this.toItem(r, saved));
  }

  /** Schlagzeilen für Home */
  headlines(): NewsItem[] {
    const n = getSetting(this.db, "news").homeCount;
    return n === 0 ? [] : this.list("wichtig", n);
  }

  get(id: string): NewsItem | null {
    const r = this.db.select().from(newsItems).where(eq(newsItems.id, id)).get();
    if (r) return this.toItem(r, this.savedIds());
    const s = this.db.select().from(newsSaved).where(eq(newsSaved.id, id)).get();
    return s ? { ...(JSON.parse(s.itemJson) as NewsItem), saved: true } : null;
  }

  save(id: string, on: boolean): NewsItem {
    const item = this.get(id);
    if (!item) throw new AppError(404, "Diese Meldung gibt es nicht mehr.");
    if (on)
      this.db
        .insert(newsSaved)
        .values({ id, itemJson: JSON.stringify({ ...item, saved: true }) })
        .onConflictDoNothing()
        .run();
    else this.db.delete(newsSaved).where(eq(newsSaved.id, id)).run();
    return { ...item, saved: on };
  }

  async image(id: string): Promise<{ data: Buffer; type: string } | null> {
    if (!this.imageDir) return null;
    const r = this.db.select().from(newsItems).where(eq(newsItems.id, id)).get();
    if (!r?.imageFile) return null;
    try {
      const data = await readFile(join(this.imageDir, r.imageFile));
      const type = await readFile(join(this.imageDir, `${r.imageFile}.type`), "utf8").catch(
        () => "image/jpeg",
      );
      return { data, type: type.startsWith("image/") ? type.trim() : "image/jpeg" };
    } catch {
      return null;
    }
  }

  /** Für den Zustand in der Oberfläche */
  status() {
    return {
      lastOkAt: this.lastOkAt,
      lastError: this.lastError,
      hasData:
        this.db
          .select({ id: newsItems.id })
          .from(newsItems)
          .where(isNotNull(newsItems.id))
          .limit(1)
          .all().length > 0,
    };
  }
}
