import type { DocumentArea, DocumentCategory, DocumentCollection } from "@cockpit/shared";
import { isDocumentType } from "./doc-naming.js";

/** Art laut Namensschema „JJJJ-MM-TT Art Absender – Person“ (Datum darf auch JJJJ-MM sein); sonst null. */
export function artOf(name: string): string | null {
  const m = /^\d{4}-\d{2}(?:-\d{2})?\s+(\S+)/.exec(name.trim());
  const art = m?.[1];
  return art && isDocumentType(art) ? art : null;
}

const BY_ART: Record<string, { area: DocumentArea; taxRelevant?: boolean }> = {
  Steuerbescheid: { area: "finanzen", taxRelevant: true },
  Steuererklärung: { area: "finanzen", taxRelevant: true },
  Kontoauszug: { area: "finanzen" },
  Arztbrief: { area: "gesundheit" },
  Befund: { area: "gesundheit" },
  Rezept: { area: "gesundheit" },
  Lohnabrechnung: { area: "arbeit" },
  Zeugnis: { area: "arbeit" },
  Police: { area: "versicherung" },
  Schadenmeldung: { area: "versicherung" },
};

const BY_CATEGORY: Partial<
  Record<DocumentCategory, { area: DocumentArea; taxRelevant?: boolean }>
> = {
  versicherung: { area: "versicherung" },
  gesundheit: { area: "gesundheit" },
  bank: { area: "finanzen" },
  steuer: { area: "finanzen", taxRelevant: true },
};

/**
 * Bereich für ein Dokument: zuerst nach der Art (aus dem Namen), sonst nach der alten Kategorie, sonst
 * „Sonstiges“. Wohnen und Auto lassen sich nicht erkennen; die setzt Tom von Hand.
 */
export function areaFor(
  name: string,
  category: string,
): { area: DocumentArea; taxRelevant: boolean } {
  const art = artOf(name);
  const hit = (art ? BY_ART[art] : undefined) ?? BY_CATEGORY[category as DocumentCategory];
  return { area: hit?.area ?? "sonstiges", taxRelevant: hit?.taxRelevant ?? false };
}

/** Gehört das Dokument in den Sammelordner? */
export function inCollection(
  c: DocumentCollection,
  doc: { name: string; taxRelevant: boolean },
): boolean {
  const art = artOf(doc.name);
  if (c === "rechnungen") return art === "Rechnung";
  return doc.taxRelevant || art === "Bescheid" || art === "Steuerbescheid";
}
