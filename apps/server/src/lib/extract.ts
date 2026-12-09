import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import TurndownService from "turndown";

/** Seitentext für das Modell wird auf diese Länge gekürzt. */
export const MAX_PAGE_CHARS = 10_000;

export interface ExtractedRecipe {
  titel: string;
  zutaten: string[];
  schritte: string[];
  /** Nur gesetzt, wenn die Seite Abschnitte kennt (z. B. „Teig“, „Füllung“) */
  abschnitte?: { titel: string; schritte: string[] }[];
  portionen?: number;
  vorbereitungMin?: number;
  kochenMin?: number;
  /** Laut Seite, sonst Vorbereitung + Kochen */
  gesamtMin?: number;
}

export interface ExtractedProduct {
  name: string;
  preis?: number;
  waehrung?: string;
  haendler?: string;
}

export interface ExtractedPage {
  titel: string;
  recipe?: ExtractedRecipe;
  products: ExtractedProduct[];
  /** Lesbarer Text (Markdown), gekürzt */
  text: string;
}

const strip = (s: unknown): string =>
  typeof s === "string"
    ? s
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/\s+/g, " ")
        .trim()
    : "";

/** ISO-8601-Dauer („PT1H30M“, „P0DT45M“) in Minuten. */
export function durationMinutes(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = value.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return undefined;
  const mins = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return mins > 0 ? mins : undefined;
}

const typesOf = (node: Record<string, unknown>): string[] => {
  const t = node["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string");
};

/** Alle Objekte aus allen JSON-LD-Blöcken (auch in `@graph` und Listen), flach. */
function jsonLdNodes(doc: Document): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (v: unknown, depth: number) => {
    if (depth > 6 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
      return;
    }
    const node = v as Record<string, unknown>;
    out.push(node);
    if (node["@graph"]) visit(node["@graph"], depth + 1);
  };
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(s.textContent ?? ""), 0);
    } catch {
      // kaputter Block: überspringen
    }
  }
  return out;
}

function stepsOf(value: unknown): {
  flat: string[];
  sections: { titel: string; schritte: string[] }[];
} {
  const flat: string[] = [];
  const sections: { titel: string; schritte: string[] }[] = [];
  const walk = (v: unknown, into: string[], depth: number) => {
    if (depth > 4 || v == null) return;
    if (typeof v === "string") {
      // Eine einzige Zeichenkette kann mehrere Schritte enthalten
      for (const part of v.split(/\r?\n+/)) {
        const t = strip(part);
        if (t) into.push(t);
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) walk(x, into, depth + 1);
      return;
    }
    if (typeof v === "object") {
      const node = v as Record<string, unknown>;
      if (typesOf(node).includes("HowToSection") && node.itemListElement) {
        const own: string[] = [];
        walk(node.itemListElement, own, depth + 1);
        sections.push({ titel: strip(node.name), schritte: own });
        into.push(...own);
        return;
      }
      const text = strip(node.text) || strip(node.name);
      if (text) into.push(text);
    }
  };
  walk(value, flat, 0);
  return { flat, sections };
}

function yieldNumber(v: unknown): number | undefined {
  const first = Array.isArray(v) ? v[0] : v;
  const m = String(first ?? "").match(/\d+/);
  const n = m ? Number(m[0]) : Number.NaN;
  return Number.isFinite(n) && n > 0 && n < 1000 ? n : undefined;
}

function toRecipe(node: Record<string, unknown>): ExtractedRecipe | null {
  const zutaten = (Array.isArray(node.recipeIngredient) ? node.recipeIngredient : [])
    .map(strip)
    .filter(Boolean);
  const steps = stepsOf(node.recipeInstructions);
  if (zutaten.length === 0 && steps.flat.length === 0) return null;
  const prep = durationMinutes(node.prepTime);
  const cook = durationMinutes(node.cookTime);
  const total =
    durationMinutes(node.totalTime) ?? (prep || cook ? (prep ?? 0) + (cook ?? 0) : undefined);
  return {
    titel: strip(node.name) || "Rezept",
    zutaten,
    schritte: steps.flat,
    ...(steps.sections.length > 0 ? { abschnitte: steps.sections } : {}),
    ...(yieldNumber(node.recipeYield) ? { portionen: yieldNumber(node.recipeYield) } : {}),
    ...(prep ? { vorbereitungMin: prep } : {}),
    ...(cook ? { kochenMin: cook } : {}),
    ...(total ? { gesamtMin: total } : {}),
  };
}

function priceOf(offers: unknown): { preis?: number; waehrung?: string; haendler?: string } {
  const list = Array.isArray(offers) ? offers : [offers];
  for (const o of list) {
    if (!o || typeof o !== "object") continue;
    const offer = o as Record<string, unknown>;
    const raw = offer.price ?? offer.lowPrice;
    const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(",", "."));
    if (Number.isFinite(n) && n >= 0 && raw !== undefined && raw !== "") {
      const seller = offer.seller as Record<string, unknown> | undefined;
      return {
        preis: n,
        ...(typeof offer.priceCurrency === "string" ? { waehrung: offer.priceCurrency } : {}),
        ...(seller && strip(seller.name) ? { haendler: strip(seller.name) } : {}),
      };
    }
  }
  return {};
}

function toProduct(node: Record<string, unknown>): ExtractedProduct | null {
  const name = strip(node.name);
  if (!name) return null;
  return { name, ...priceOf(node.offers) };
}

/** Lesbarer Text der Seite (Readability → Markdown), gekürzt. */
function readableText(html: string, url: string): { titel: string; text: string } {
  const dom = new JSDOM(html, { url });
  const article = new Readability(dom.window.document).parse();
  if (!article?.content) {
    const t = strip(dom.window.document.body?.textContent ?? "");
    return { titel: strip(dom.window.document.title), text: t.slice(0, MAX_PAGE_CHARS) };
  }
  const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
  // Bilder aus fremden Adressen kommen nie in den Text
  turndown.addRule("keine-bilder", {
    filter: ["img", "picture", "svg"] as never,
    replacement: () => "",
  });
  const md = turndown.remove(["script", "style", "iframe"]).turndown(article.content);
  return {
    titel: strip(article.title),
    text: md
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, MAX_PAGE_CHARS),
  };
}

/** Seite auswerten: zuerst strukturierte Daten (Rezept, Produkt), dazu der lesbare Text. */
export function extractPage(html: string, url: string): ExtractedPage {
  // Keine Skripte, keine Nachlade-Ressourcen: JSDOM führt hier nichts aus
  const dom = new JSDOM(html, { url });
  const nodes = jsonLdNodes(dom.window.document);
  const recipeNode = nodes.find((n) => typesOf(n).includes("Recipe"));
  const recipe = recipeNode ? (toRecipe(recipeNode) ?? undefined) : undefined;
  const products = nodes
    .filter((n) => typesOf(n).includes("Product"))
    .map(toProduct)
    .filter((p): p is ExtractedProduct => p !== null)
    .slice(0, 10);
  const readable = readableText(html, url);
  return {
    titel: recipe?.titel ?? readable.titel ?? strip(dom.window.document.title),
    ...(recipe ? { recipe } : {}),
    products,
    text: readable.text,
  };
}
