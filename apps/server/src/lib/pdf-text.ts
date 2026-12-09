import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Liest den Text eines PDFs, Seite für Seite. */
export interface TextReader {
  read(pdf: Uint8Array): Promise<string[]>;
}

/**
 * Prüft, ob eine Textebene brauchbar ist. Manche PDFs (Lohnsoftware, falsche Schrift-Einbettung) liefern
 * Zeichensalat („¥¥§§¨ !"#$%&“): dann ist der Text unbrauchbar und die Seite wird per OCR gelesen.
 * Unbrauchbar = viele Zeichen außerhalb des üblichen deutschen Zeichensatzes oder fast keine echten Wörter.
 */
export function isGarbageText(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 40) return true;
  const common = compact.match(/[A-Za-z0-9ÄÖÜäöüß€.,:;!?()/&%+*#'"=<>_@-]/g)?.length ?? 0;
  if (common / compact.length < 0.9) return true;
  // Echte Seiten haben viele ganze Wörter; Salat besteht aus Satzzeichen und Einzelbuchstaben
  const words = text.split(/\s+/).filter((t) => /^[A-Za-zÄÖÜäöüß]{4,}[.,:;]?$/.test(t)).length;
  return compact.length >= 200 && words < 12;
}

/** Seiten mit weniger Zeichen gelten als Bild ohne Textebene und werden per OCR gelesen. */
const MIN_TEXT_CHARS = 40;
const MAX_PAGES = 100;

/**
 * PDF-Textebene mit `pdftotext` (Poppler), Bildseiten mit `pdftoppm` + `tesseract` (Deutsch).
 * Läuft komplett lokal; Seiten werden nacheinander gelesen, damit der kleine Server nicht überlastet wird.
 */
export class CliTextReader implements TextReader {
  async read(pdf: Uint8Array): Promise<string[]> {
    const dir = await mkdtemp(join(tmpdir(), "cockpit-doc-"));
    try {
      const file = join(dir, "in.pdf");
      await writeFile(file, pdf);
      const { stdout } = await run("pdftotext", ["-layout", "-enc", "UTF-8", file, "-"], {
        maxBuffer: 64 * 1024 * 1024,
        timeout: 60_000,
      });
      const pages = stdout.split("\f");
      if (pages.length > 1 && pages[pages.length - 1]?.trim() === "") pages.pop();
      const limited = pages.slice(0, MAX_PAGES);
      for (let i = 0; i < limited.length; i++) {
        const layer = (limited[i] ?? "").trim();
        if (layer.length >= MIN_TEXT_CHARS && !isGarbageText(layer)) continue;
        const base = join(dir, `p${i + 1}`);
        await run(
          "pdftoppm",
          [
            "-r",
            "300",
            "-f",
            String(i + 1),
            "-l",
            String(i + 1),
            "-png",
            "-singlefile",
            file,
            base,
          ],
          { timeout: 120_000 },
        );
        const ocr = await run("tesseract", [`${base}.png`, "stdout", "-l", "deu"], {
          maxBuffer: 16 * 1024 * 1024,
          timeout: 180_000,
        });
        limited[i] = ocr.stdout;
      }
      return limited;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
