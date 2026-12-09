import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { AppError } from "./errors.js";

const run = promisify(execFile);

/** iPhone-Fotos (HEIC/HEIF) in JPEG umwandeln; im Image steckt dafür `libheif-examples` */
export type HeicConverter = (data: Uint8Array) => Promise<Uint8Array>;

/** Ist das ein HEIC-Foto? (Typ fehlt bei geteilten Dateien oft, dann zählt die Endung) */
export const isHeic = (name: string, type: string) =>
  /^image\/hei[cf]/i.test(type) || /\.hei[cf]$/i.test(name);

/** Wandelt mit `heif-convert` (ältere libheif) bzw. `heif-dec` (neuere) in einem leeren Arbeitsordner um. */
export const heifConvert: HeicConverter = async (data) => {
  const dir = await mkdtemp(join(tmpdir(), "heic-"));
  try {
    const src = join(dir, "foto.heic");
    const out = join(dir, "foto.jpg");
    await writeFile(src, data);
    for (const bin of ["heif-convert", "heif-dec"]) {
      try {
        await run(bin, ["-q", "90", src, out], { timeout: 60_000 });
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") break;
      }
    }
    // Enthält die Datei mehrere Bilder, heißen die Ergebnisse foto-1.jpg, foto-2.jpg …: das erste nehmen
    const jpg = (await readdir(dir)).filter((f) => f.endsWith(".jpg")).sort()[0];
    if (!jpg) throw new Error("kein Ergebnis");
    return new Uint8Array(await readFile(join(dir, jpg)));
  } catch {
    throw new AppError(400, "Das Foto ließ sich nicht umwandeln (HEIC)");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
