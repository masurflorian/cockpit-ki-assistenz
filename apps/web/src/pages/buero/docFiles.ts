import { type Document, type DocumentArea, PRIVATE_AREAS } from "@cockpit/shared";
import { AREA_LABEL } from "../../docAreas";

export type FolderKey = DocumentArea | "rechnungen" | "steuer";

export interface Folder {
  key: FolderKey;
  label: string;
  /** Sammelordner: zeigt Dokumente aus allen Bereichen */
  smart?: string;
  priv?: boolean;
}

/** Ordner der Ablage in der Reihenfolge des Prototyps; Rechnungen und Steuer sammeln quer */
export const FOLDERS: Folder[] = [
  { key: "rechnungen", label: "Rechnungen", smart: "Alle Rechnungen aus allen Bereichen." },
  { key: "wohnen", label: AREA_LABEL.wohnen },
  { key: "versicherung", label: AREA_LABEL.versicherung },
  { key: "gesundheit", label: AREA_LABEL.gesundheit, priv: true },
  { key: "finanzen", label: AREA_LABEL.finanzen, priv: true },
  {
    key: "steuer",
    label: "Steuer",
    smart: "Alles, was du als steuerrelevant markiert hast, plus Bescheide.",
  },
  { key: "arbeit", label: AREA_LABEL.arbeit, priv: true },
  { key: "auto", label: AREA_LABEL.auto },
  { key: "sonstiges", label: AREA_LABEL.sonstiges },
];

export const folderOf = (key: string) => FOLDERS.find((f) => f.key === key);

const NAME_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?\s+(\S+)(?:\s+(.+))?$/;

/** Teile eines Namens nach Schema „JJJJ-MM-TT Art Absender – Person“; fehlt das Schema, null */
export function nameParts(name: string) {
  const m = NAME_RE.exec(name.trim());
  if (!m) return null;
  const [, y, mo, d, art, rest] = m;
  const [sender, person] = (rest ?? "").split(" – ");
  return {
    date: d ? `${y}-${mo}-${d}` : `${y}-${mo}`,
    year: y ?? "",
    art: art ?? "",
    sender: sender?.trim() || null,
    person: person?.trim() || null,
  };
}

/** Gehört das Dokument in den Ordner? (Sammelordner wie auf dem Server, lib/doc-areas.ts) */
export function inFolder(key: FolderKey, d: Pick<Document, "name" | "area" | "taxRelevant">) {
  const art = nameParts(d.name)?.art;
  if (key === "rechnungen") return art === "Rechnung";
  if (key === "steuer") return d.taxRelevant || art === "Bescheid" || art === "Steuerbescheid";
  return d.area === key;
}

/** Privat für die Assistentin: einzeln gesperrt oder in einem privaten Bereich */
export const isPrivate = (d: Pick<Document, "private" | "area">) =>
  d.private || PRIVATE_AREAS.includes(d.area);

/** Datum des Dokuments: aus dem Namen, sonst Tag des Ablegens */
export const docDate = (d: Pick<Document, "name" | "createdAt">) =>
  nameParts(d.name)?.date ?? d.createdAt.slice(0, 10);

/** „18.11.2026“ bzw. „11.2026“ */
export const dmy = (iso: string) => iso.split("-").reverse().join(".");

export const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Unterzeile einer Datei: „Gesundheit · 18.11.2026 · 296 KB“ */
export function fileMeta(d: Document, withArea: boolean) {
  const area = withArea ? `${AREA_LABEL[d.area]} · ` : "";
  return `${area}${dmy(docDate(d))} · ${sizeLabel(d.sizeBytes)}`;
}

export type SortMode = "datum" | "name";

/** Datum: neueste zuerst; Name: ohne das Datum vorn, alphabetisch */
export function sortDocs(list: Document[], mode: SortMode): Document[] {
  const strip = (n: string) => n.replace(/^\d{4}-\d{2}(?:-\d{2})?\s+/, "");
  return [...list].sort((a, b) =>
    mode === "name"
      ? strip(a.name).localeCompare(strip(b.name), "de")
      : docDate(b).localeCompare(docDate(a)) || b.createdAt.localeCompare(a.createdAt),
  );
}

export const docCount = (n: number) => (n === 1 ? "1 Dokument" : `${n} Dokumente`);
export const fileCount = (n: number) => (n === 1 ? "1 Datei" : `${n} Dateien`);
