import {
  adaptiveBlackWhite,
  autoOutputSize,
  type Corners,
  MAX_SIDE,
  type Pixels,
  rotate90,
  toPixelCorners,
  warpPerspective,
} from "./imageOps";

/** Größe der Bilder im Editor (schnell, spart Speicher); das Ergebnis wird beim „Fertig“ voll gerechnet */
export const PREVIEW_SIDE = 1200;
/** Miniaturen in der Seitenleiste */
export const THUMB_SIDE = 160;
/** Reicht der Speicher nicht, wird es mit dieser Größe noch einmal versucht */
const FALLBACK_SIDE = 1400;

export type Filter = "original" | "sw";

/** Was zum Rechnen einer Seite nötig ist */
export interface PageInput {
  file: Blob;
  /** relativ (0 bis 1) zum unbearbeiteten Bild */
  corners: Corners;
  /** Vierteldrehungen im Uhrzeigersinn */
  rotation: number;
  filter: Filter;
}

/** Bild als ImageBitmap, aufrecht laut EXIF und mit langer Seite höchstens `maxSide` */
export async function loadBitmap(file: Blob, maxSide: number): Promise<ImageBitmap> {
  let full: ImageBitmap;
  try {
    full = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Ältere Browser ohne die Option: über ein <img> (dreht nach EXIF von selbst)
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      full = await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, maxSide / Math.max(full.width, full.height));
  if (scale === 1) return full;
  const small = await createImageBitmap(full, {
    resizeWidth: Math.max(1, Math.round(full.width * scale)),
    resizeHeight: Math.max(1, Math.round(full.height * scale)),
    resizeQuality: "high",
  });
  full.close();
  return small;
}

function canvas(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Das Bild lässt sich hier nicht bearbeiten (kein Canvas).");
  return { c, ctx };
}

export function bitmapToPixels(bitmap: ImageBitmap): Pixels {
  const { ctx } = canvas(bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { data: img.data, width: img.width, height: img.height };
}

export function pixelsToBlob(p: Pixels, quality = 0.85): Promise<Blob> {
  const { c, ctx } = canvas(p.width, p.height);
  ctx.putImageData(
    new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height),
    0,
    0,
  );
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Das Bild ließ sich nicht speichern."))),
      "image/jpeg",
      quality,
    ),
  );
}

/** Seite rechnen: entzerren, drehen, Filter (rein auf Pixeln) */
export function processPixels(src: Pixels, page: Omit<PageInput, "file">, maxSide: number): Pixels {
  const corners = toPixelCorners(page.corners, src.width, src.height);
  const size = autoOutputSize(corners, maxSide);
  let out = warpPerspective(src, corners, size.width, size.height);
  if (page.rotation % 4 !== 0) out = rotate90(out, page.rotation);
  if (page.filter === "sw") out = adaptiveBlackWhite(out);
  return out;
}

/** Bild für den Editor (lange Seite 1200) als Objekt-Adresse; die Seite selbst bleibt das Original */
export async function preparePreview(
  file: Blob,
): Promise<{ url: string; width: number; height: number }> {
  const bitmap = await loadBitmap(file, PREVIEW_SIDE);
  try {
    const blob = await pixelsToBlob(bitmapToPixels(bitmap), 0.8);
    return { url: URL.createObjectURL(blob), width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/** Miniatur des Ergebnisses (aus dem kleinen Vorschaubild, damit es schnell geht) */
export async function renderThumb(
  previewUrl: string,
  page: Omit<PageInput, "file">,
): Promise<string> {
  const blob = await (await fetch(previewUrl)).blob();
  const bitmap = await loadBitmap(blob, THUMB_SIDE * 2);
  try {
    const out = processPixels(bitmapToPixels(bitmap), page, THUMB_SIDE);
    return URL.createObjectURL(await pixelsToBlob(out, 0.7));
  } finally {
    bitmap.close();
  }
}

/** Endgültige Seite in voller Auflösung (lange Seite ≤ 2200) als JPEG-Datei. Höchstens ein großes Bild gleichzeitig. */
export async function renderPage(page: PageInput, index: number): Promise<File> {
  const attempt = async (maxSide: number) => {
    const bitmap = await loadBitmap(page.file, maxSide);
    try {
      const out = processPixels(bitmapToPixels(bitmap), page, maxSide);
      return await pixelsToBlob(out);
    } finally {
      bitmap.close();
    }
  };
  let blob: Blob;
  try {
    blob = await attempt(MAX_SIDE);
  } catch {
    // Speicher zu knapp (große Fotos auf älteren iPhones): kleiner rechnen
    blob = await attempt(FALLBACK_SIDE);
  }
  return new File([blob], `scan-${index + 1}.jpg`, { type: "image/jpeg" });
}
