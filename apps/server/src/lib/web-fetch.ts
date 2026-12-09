import { lookup as dnsLookup, promises as dnsPromises } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

/**
 * Sicherer Seitenabruf für die Recherche. Der Server soll nur öffentliche Webseiten lesen, nie das Heimnetz,
 * Tailscale oder sich selbst. Darum: nur http/https auf Port 80/443, jede Adresse (auch nach Umleitungen und
 * beim Verbinden selbst) gegen private Bereiche prüfen, Größe, Zeit und Umleitungen begrenzen.
 */

export const FETCH_USER_AGENT = "Cockpit-Recherche (privat)";
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROBOTS_BYTES = 200 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;

export class WebFetchError extends Error {
  constructor(
    readonly code:
      | "invalid-url"
      | "blocked"
      | "robots"
      | "too-large"
      | "not-html"
      | "http"
      | "network"
      | "redirects",
    message: string,
  ) {
    super(message);
    this.name = "WebFetchError";
  }
}

// ---------- Adressen prüfen ----------

const v4Parts = (ip: string): number[] | null => {
  const p = ip.split(".");
  if (p.length !== 4) return null;
  const n = p.map((x) => (/^\d{1,3}$/.test(x) ? Number(x) : Number.NaN));
  return n.every((x) => x >= 0 && x <= 255) ? n : null;
};

function blockedV4(parts: number[]): boolean {
  const [a, b, c] = parts as [number, number, number, number];
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // 100.64/10: Tailscale und CGNAT
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) || // 192.0.0/24
    (a === 192 && b === 0 && c === 2) || // Dokumentation
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // Test-Bereich
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // Multicast, reserviert, Broadcast
  );
}

/** IPv6 in acht Gruppen zerlegen (inkl. „::“ und angehängter IPv4-Schreibweise); null = kein gültiges IPv6. */
function expandV6(input: string): number[] | null {
  let ip = input.toLowerCase();
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  const tail = ip.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const v4 = v4Parts(tail[1] as string);
    if (!v4) return null;
    const hi = ((v4[0] as number) << 8) | (v4[1] as number);
    const lo = ((v4[2] as number) << 8) | (v4[3] as number);
    ip = `${ip.slice(0, ip.length - (tail[1] as string).length)}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const toGroups = (s: string) => (s === "" ? [] : s.split(":"));
  const head = toGroups(halves[0] as string);
  const rest = halves.length === 2 ? toGroups(halves[1] as string) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...(halves.length === 2 ? Array(missing).fill("0") : []), ...rest];
  const nums = all.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? Number.parseInt(g, 16) : Number.NaN));
  return nums.length === 8 && nums.every((n) => !Number.isNaN(n)) ? nums : null;
}

/** true = diese Adresse darf nie angesprochen werden (oder ist unlesbar → im Zweifel gesperrt). */
export function isBlockedIp(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "");
  const kind = isIP(bare);
  if (kind === 4) {
    const parts = v4Parts(bare);
    return !parts || blockedV4(parts);
  }
  if (kind === 6) {
    const g = expandV6(bare);
    if (!g) return true;
    const embedded = (hi: number, lo: number) => blockedV4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
    const firstFiveZero = g.slice(0, 5).every((x) => x === 0);
    if (g.every((x) => x === 0)) return true; // ::
    if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
    if (firstFiveZero && g[5] === 0xffff) return embedded(g[6] as number, g[7] as number); // ::ffff:a.b.c.d
    if (g.slice(0, 6).every((x) => x === 0)) return embedded(g[6] as number, g[7] as number); // ::a.b.c.d
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
      return embedded(g[6] as number, g[7] as number); // NAT64
    }
    if (g[0] === 0x2002) return embedded(g[1] as number, g[2] as number); // 6to4
    if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
    if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // Dokumentation
    if (((g[0] as number) & 0xfe00) === 0xfc00) return true; // fc00::/7
    if (((g[0] as number) & 0xffc0) === 0xfe80) return true; // fe80::/10
    if (((g[0] as number) & 0xff00) === 0xff00) return true; // Multicast
    return false;
  }
  return true; // keine Adresse
}

const BLOCKED_SUFFIXES = [".local", ".internal", ".localhost", ".lan", ".home", ".ts.net"];

/** Prüft nur die Schreibweise der Adresse; wohin der Name zeigt, prüft `assertPublicHost`. */
export function parseWebUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WebFetchError("invalid-url", "Das ist keine gültige Adresse.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new WebFetchError("invalid-url", "Nur http- und https-Adressen sind erlaubt.");
  }
  if (url.username || url.password) {
    throw new WebFetchError("invalid-url", "Adressen mit Zugangsdaten sind nicht erlaubt.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new WebFetchError("blocked", "Nur die Ports 80 und 443 sind erlaubt.");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new WebFetchError("blocked", "Diese Adresse gehört nicht zum öffentlichen Internet.");
  }
  if (isIP(host.replace(/^\[|\]$/g, "")) && isBlockedIp(host)) {
    throw new WebFetchError("blocked", "Diese Adresse gehört nicht zum öffentlichen Internet.");
  }
  return url;
}

export type HostResolver = (hostname: string) => Promise<string[]>;

const defaultResolver: HostResolver = async (hostname) => {
  const found = await dnsPromises.lookup(hostname, { all: true });
  return found.map((f) => f.address);
};

async function assertPublicHost(url: URL, resolver: HostResolver) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return; // wurde schon in parseWebUrl geprüft
  let addresses: string[];
  try {
    addresses = await resolver(host);
  } catch {
    throw new WebFetchError("network", "Die Adresse ließ sich nicht auflösen.");
  }
  if (addresses.length === 0 || addresses.some(isBlockedIp)) {
    throw new WebFetchError("blocked", "Diese Adresse gehört nicht zum öffentlichen Internet.");
  }
}

// ---------- Verbinden: Prüfung direkt beim Aufbau der Verbindung (gegen DNS-Rebinding) ----------

type LookupCb = (err: Error | null, address?: unknown, family?: number) => void;

/**
 * Namensauflösung für die Verbindung selbst. Die Adressen, die hier geprüft werden, sind genau die, mit denen
 * verbunden wird. Ein zweiter, anderer DNS-Treffer kann also nicht nachträglich ins Heimnetz zeigen.
 */
export function guardedLookup(
  hostname: string,
  options: { all?: boolean; family?: number } | undefined,
  cb: LookupCb,
): void {
  dnsLookup(hostname, { ...(options ?? {}), all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = addresses as { address: string; family: number }[];
    if (list.length === 0 || list.some((a) => isBlockedIp(a.address))) {
      return cb(new Error("Adresse gesperrt"));
    }
    if (options?.all) return cb(null, list);
    const first = list[0] as { address: string; family: number };
    return cb(null, first.address, first.family);
  });
}

let sharedAgent: Agent | null = null;
function guardedAgent(): Agent {
  sharedAgent ??= new Agent({
    connect: { lookup: guardedLookup as never },
    maxRedirections: 0,
  } as never);
  return sharedAgent;
}

export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

const defaultFetch: FetchImpl = (url, init) =>
  undiciFetch(url, {
    ...(init as object),
    dispatcher: guardedAgent(),
  } as never) as unknown as Promise<Response>;

export interface WebFetchDeps {
  resolver?: HostResolver;
  fetchImpl?: FetchImpl;
}

// ---------- Lesen ----------

async function readLimited(res: Response, limit: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > limit) throw new WebFetchError("too-large", "Die Seite ist zu groß.");
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new WebFetchError("too-large", "Die Seite ist zu groß.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = contentType.match(/charset=([^;\s]+)/i)?.[1]?.replace(/["']/g, "");
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Eine Anfrage mit eigener Umleitungs-Behandlung: jeder Sprung wird neu geprüft. */
async function getChecked(
  start: URL,
  deps: Required<WebFetchDeps>,
  opts: { limit: number; accept: string; requireHtml: boolean },
): Promise<{ url: URL; status: number; contentType: string; body: Uint8Array }> {
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    current = parseWebUrl(current.href);
    await assertPublicHost(current, deps.resolver);
    let res: Response;
    try {
      res = await deps.fetchImpl(current.href, {
        method: "GET",
        redirect: "manual",
        headers: {
          "user-agent": FETCH_USER_AGENT,
          accept: opts.accept,
          "accept-language": "de-DE,de;q=0.9,en;q=0.5",
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      if (e instanceof WebFetchError) throw e;
      throw new WebFetchError("network", "Die Seite ließ sich nicht abrufen.");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      try {
        current = new URL(res.headers.get("location") as string, current);
      } catch {
        throw new WebFetchError("invalid-url", "Ungültige Weiterleitung.");
      }
      continue;
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (opts.requireHtml && res.ok && !/^(text\/html|application\/xhtml\+xml)/i.test(contentType)) {
      await res.body?.cancel().catch(() => {});
      throw new WebFetchError("not-html", "Das ist keine Webseite (kein HTML).");
    }
    let body: Uint8Array;
    try {
      body = await readLimited(res, opts.limit);
    } catch (e) {
      if (e instanceof WebFetchError) throw e;
      throw new WebFetchError("network", "Die Seite ließ sich nicht vollständig lesen.");
    }
    return { url: current, status: res.status, contentType, body };
  }
  throw new WebFetchError("redirects", "Zu viele Weiterleitungen.");
}

// ---------- robots.txt ----------

/** Einfache Auswertung: gilt für „*“ und für unseren Namen; längste passende Regel gewinnt, Allow vor Disallow. */
export function robotsAllows(robots: string, path: string): boolean {
  type Rule = { allow: boolean; prefix: string };
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-zA-Z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const value = (m[2] as string).trim();
    if (key === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (current && (key === "allow" || key === "disallow")) {
        current.rules.push({ allow: key === "allow", prefix: value });
      }
    }
  }
  const mine = groups.filter((g) =>
    g.agents.some((a) => a !== "*" && "cockpit-recherche".includes(a)),
  );
  const chosen = mine.length > 0 ? mine : groups.filter((g) => g.agents.includes("*"));
  let best: Rule | null = null;
  for (const g of chosen) {
    for (const r of g.rules) {
      if (r.prefix === "") continue; // leeres Disallow = alles erlaubt
      if (!path.startsWith(r.prefix.replace(/\*$/, ""))) continue;
      if (
        !best ||
        r.prefix.length > best.prefix.length ||
        (r.prefix.length === best.prefix.length && r.allow)
      ) {
        best = r;
      }
    }
  }
  return best ? best.allow : true;
}

async function checkRobots(url: URL, deps: Required<WebFetchDeps>) {
  try {
    const robotsUrl = new URL("/robots.txt", url.origin);
    const r = await getChecked(robotsUrl, deps, {
      limit: MAX_ROBOTS_BYTES,
      accept: "text/plain",
      requireHtml: false,
    });
    if (r.status >= 400) return; // keine robots.txt: erlaubt
    if (!robotsAllows(decode(r.body, r.contentType), url.pathname + url.search)) {
      throw new WebFetchError(
        "robots",
        "Die Seite erlaubt automatisches Lesen nicht (robots.txt).",
      );
    }
  } catch (e) {
    if (e instanceof WebFetchError && e.code === "robots") throw e;
    // robots.txt nicht erreichbar: nicht abbrechen, die Seite selbst wird ohnehin geprüft
  }
}

export interface FetchedPage {
  /** Adresse nach Weiterleitungen */
  url: string;
  html: string;
}

/** Eine öffentliche Webseite als HTML holen. Wirft `WebFetchError` mit verständlichem Text. */
export async function fetchPage(rawUrl: string, deps: WebFetchDeps = {}): Promise<FetchedPage> {
  const full: Required<WebFetchDeps> = {
    resolver: deps.resolver ?? defaultResolver,
    fetchImpl: deps.fetchImpl ?? defaultFetch,
  };
  const start = parseWebUrl(rawUrl);
  await assertPublicHost(start, full.resolver);
  await checkRobots(start, full);
  const r = await getChecked(start, full, {
    limit: MAX_BYTES,
    accept: "text/html,application/xhtml+xml",
    requireHtml: true,
  });
  if (r.status === 404 || r.status === 410)
    throw new WebFetchError("http", "Die Seite gibt es nicht (404).");
  if (r.status === 403 || r.status === 429 || r.status === 503) {
    throw new WebFetchError(
      "http",
      "Die Seite lässt automatische Abrufe nicht zu (Bot-Schutz). Ich umgehe das nicht.",
    );
  }
  if (r.status >= 400)
    throw new WebFetchError("http", `Die Seite meldet einen Fehler (${r.status}).`);
  return { url: r.url.href, html: decode(r.body, r.contentType) };
}
