import type { DocumentArea, DocumentCategory } from "@cockpit/shared";

/** Anzeigenamen der Bereiche der Dateiablage */
export const AREA_LABEL: Record<DocumentArea, string> = {
  wohnen: "Wohnen",
  versicherung: "Versicherung",
  gesundheit: "Gesundheit",
  finanzen: "Finanzen",
  arbeit: "Arbeit & Lohn",
  auto: "Auto",
  sonstiges: "Sonstiges",
};

/** Alte Kategorien (bleiben bis nach dem Umbau in den Daten; Vorschläge der Benennung nennen sie noch) */
export const CATEGORY_LABEL: Record<DocumentCategory, string> = {
  vertrag: "Vertrag",
  versicherung: "Versicherung",
  beleg: "Beleg",
  steuer: "Steuer",
  amt: "Amt",
  gesundheit: "Gesundheit",
  bank: "Bank",
  sonstiges: "Sonstiges",
};
