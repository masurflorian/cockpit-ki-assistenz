import type { Contract } from "@cockpit/shared";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import type { Db } from "../db/index.js";
import { type IsoDate, isIsoDate } from "../lib/time.js";
import { getSetting } from "../settings.js";

/**
 * Kündigungsschreiben aus den bestätigten Vertragsdaten. Bewusst ohne Sprachmodell: Der Text ist fest, nur die
 * Angaben werden eingesetzt. Was fehlt, bleibt eine sichtbare Lücke und wird nie erfunden. Oberfläche und PDF
 * zeigen dasselbe Modell (eine Liste von Blöcken).
 */

/** Teil einer Zeile: Text, Lücke (fehlende Angabe) oder hervorgehoben (unterstrichen, z. B. die Frist) */
export type LetterPart =
  | { kind: "text"; text: string }
  | { kind: "gap"; label: string }
  | { kind: "em"; text: string };

export type LetterRole = "sender" | "recipient" | "date" | "subject" | "body" | "signature";

export type LetterBlock =
  | { kind: "line"; role: LetterRole; parts: LetterPart[] }
  | { kind: "paragraph"; parts: LetterPart[] }
  | { kind: "space" };

export interface LetterModel {
  blocks: LetterBlock[];
  /** Bezeichnungen der fehlenden Angaben, in Reihenfolge */
  gaps: string[];
}

/** Angaben, die Tom im Formular ergänzt oder ändert (leer = aus Vertrag bzw. Einstellung) */
export interface LetterFields {
  senderName?: string;
  /** mehrzeilig */
  senderAddress?: string;
  /** mehrzeilig, die Anschrift des Anbieters ist im Vertrag nicht gespeichert */
  recipientAddress?: string;
  place?: string;
  /** JJJJ-MM-TT, Standard heute */
  date?: string;
  contractNumber?: string;
}

const fmt = (d: IsoDate) => d.split("-").reverse().join(".");
const text = (t: string): LetterPart => ({ kind: "text", text: t });
const gap = (label: string): LetterPart => ({ kind: "gap", label });
const em = (t: string): LetterPart => ({ kind: "em", text: t });
const lines = (v: string | undefined) =>
  (v ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

export function cancellationLetter(
  contract: Pick<Contract, "provider" | "title" | "contractNumber" | "endsOn" | "cancelBy">,
  fields: LetterFields,
  today: IsoDate,
): LetterModel {
  const blocks: LetterBlock[] = [];
  const line = (role: LetterRole, ...parts: LetterPart[]) =>
    blocks.push({ kind: "line", role, parts });
  const space = () => blocks.push({ kind: "space" });

  const name = fields.senderName?.trim();
  const address = lines(fields.senderAddress);
  line("sender", name ? text(name) : gap("Dein Name"));
  if (address.length > 0) for (const l of address) line("sender", text(l));
  else line("sender", gap("Deine Anschrift"));
  space();

  line("recipient", text(contract.provider));
  const recipient = lines(fields.recipientAddress);
  if (recipient.length > 0) for (const l of recipient) line("recipient", text(l));
  else line("recipient", gap("Anschrift des Anbieters"));
  space();

  const date = fields.date && isIsoDate(fields.date) ? fields.date : today;
  const place = fields.place?.trim();
  line("date", text(`${place ? `${place}, ` : ""}${fmt(date)}`));
  space();

  const number = fields.contractNumber?.trim() || contract.contractNumber?.trim();
  line(
    "subject",
    text(number ? `Kündigung meines Vertrags ${number}` : "Kündigung meines Vertrags"),
  );
  if (!number) line("subject", text("Vertragsnummer: "), gap("Vertragsnummer"));
  space();

  blocks.push({ kind: "paragraph", parts: [text("Sehr geehrte Damen und Herren,")] });
  blocks.push({
    kind: "paragraph",
    parts: [
      text(
        `hiermit kündige ich meinen Vertrag${contract.title ? ` „${contract.title}“` : ""} ordentlich zum nächstmöglichen Zeitpunkt${
          contract.endsOn ? `, hilfsweise zum Vertragsende am ${fmt(contract.endsOn)}` : ""
        }.`,
      ),
      // Nur eine noch offene Frist nennen; eine verpasste wäre hier falsch
      ...(contract.cancelBy && contract.cancelBy >= date
        ? [
            text(" Die Kündigung erfolgt "),
            em(`fristgerecht bis ${fmt(contract.cancelBy)}`),
            text("."),
          ]
        : []),
    ],
  });
  blocks.push({
    kind: "paragraph",
    parts: [
      text(
        "Bitte bestätigen Sie mir den Eingang dieser Kündigung und das Datum, zu dem der Vertrag endet, schriftlich.",
      ),
    ],
  });
  blocks.push({ kind: "paragraph", parts: [text("Mit freundlichen Grüßen")] });
  space();
  space();
  line("signature", name ? text(name) : gap("Dein Name"));

  const gaps = blocks.flatMap((b) =>
    b.kind === "space" ? [] : b.parts.flatMap((p) => (p.kind === "gap" ? [p.label] : [])),
  );
  return { blocks, gaps: [...new Set(gaps)] };
}

/**
 * Entwurf mit den gemerkten Angaben: Absender aus der Einstellung „Brief“ (Name sonst „Mein Name“ aus den
 * Dokument-Einstellungen). Im Formular geänderte Felder haben Vorrang, auch wenn sie leer sind.
 */
export function draftFor(
  db: Db,
  contract: Contract,
  fields: LetterFields,
  today: IsoDate,
): LetterModel {
  const saved = getSetting(db, "letter");
  return cancellationLetter(
    contract,
    {
      ...fields,
      senderName: fields.senderName ?? (saved.senderName || getSetting(db, "documents").ownName),
      senderAddress: fields.senderAddress ?? saved.senderAddress,
    },
    today,
  );
}

const partText = (p: LetterPart) => (p.kind === "gap" ? `[${p.label}]` : p.text);

/** Der Brief als Klartext (Lücken in eckigen Klammern), z. B. für die Kurzvorschau der Assistentin. */
export function letterText(model: LetterModel): string {
  const out: string[] = [];
  for (const b of model.blocks) {
    if (b.kind === "space") out.push("");
    else out.push(b.parts.map(partText).join(""));
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Dateiname ohne Sonderzeichen: „Kuendigung Telekom Deutschland.pdf“ */
export function letterFileName(provider: string): string {
  const ascii = provider
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 _-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `Kuendigung ${ascii || "Vertrag"}.pdf`;
}

const MM = 72 / 25.4;
const PAGE = { w: 595.28, h: 841.89 };
const MARGIN = 25 * MM;
const SIZE = 11;
const LEADING = 15;

/** Brief als PDF (A4, Times, Ränder 25 mm). Lücken erscheinen als „[Bezeichnung]“. */
export async function letterPdf(model: LetterModel): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Kündigungsschreiben");
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  let page = doc.addPage([PAGE.w, PAGE.h]);
  let y = PAGE.h - MARGIN;
  const width = PAGE.w - 2 * MARGIN;
  const ink = rgb(0.17, 0.13, 0.09);

  // Standardschriften können nur WinAnsi (deutsche Umlaute, „“, – und € gehen); anderes wird zu „?“
  const safe = (font: PDFFont, s: string) =>
    [...s]
      .map((ch) => {
        try {
          font.encodeText(ch);
          return ch;
        } catch {
          return "?";
        }
      })
      .join("");

  const nextLine = (h = LEADING) => {
    y -= h;
    if (y < MARGIN) {
      page = doc.addPage([PAGE.w, PAGE.h]);
      y = PAGE.h - MARGIN - h;
    }
  };

  for (const b of model.blocks) {
    if (b.kind === "space") {
      nextLine(LEADING * 0.8);
      continue;
    }
    const font = b.kind === "line" && b.role === "subject" ? bold : regular;
    // Wörter mit Stil, damit auch umbrochene Hervorhebungen unterstrichen bleiben
    const words: { w: string; underline: boolean }[] = [];
    for (const p of b.parts) {
      for (const w of safe(font, partText(p)).split(/(\s+)/)) {
        if (w) words.push({ w, underline: p.kind === "em" });
      }
    }
    const rows: (typeof words)[] = [[]];
    let rowWidth = 0;
    for (const word of words) {
      const ww = font.widthOfTextAtSize(word.w, SIZE);
      const isSpace = /^\s+$/.test(word.w);
      if (!isSpace && rowWidth + ww > width && (rows.at(-1) as typeof words).length > 0) {
        rows.push([]);
        rowWidth = 0;
      }
      if (isSpace && (rows.at(-1) as typeof words).length === 0) continue;
      (rows.at(-1) as typeof words).push(word);
      rowWidth += ww;
    }
    for (const row of rows) {
      nextLine();
      // Gleich formatierte Wörter als ein Stück zeichnen, damit beim Kopieren die Leerzeichen erhalten bleiben
      while (row.length > 0 && /^\s+$/.test((row.at(-1) as (typeof row)[number]).w)) row.pop();
      const runs: { text: string; underline: boolean }[] = [];
      for (const r of row) {
        const last = runs.at(-1);
        if (last && last.underline === r.underline) last.text += r.w;
        else runs.push({ text: r.w, underline: r.underline });
      }
      const total = runs.reduce((sum, r) => sum + font.widthOfTextAtSize(r.text, SIZE), 0);
      let x = b.kind === "line" && b.role === "date" ? PAGE.w - MARGIN - total : MARGIN;
      for (const r of runs) {
        const ww = font.widthOfTextAtSize(r.text, SIZE);
        page.drawText(r.text, { x, y, size: SIZE, font, color: ink });
        if (r.underline) {
          page.drawLine({
            start: { x, y: y - 1.5 },
            end: { x: x + ww, y: y - 1.5 },
            thickness: 0.6,
            color: ink,
          });
        }
        x += ww;
      }
    }
    if (b.kind === "paragraph") nextLine(LEADING * 0.5);
  }
  return doc.save();
}
