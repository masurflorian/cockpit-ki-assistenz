/**
 * Reine Bildfunktionen für den Scanner, ohne DOM (in Tests ohne Canvas prüfbar). Pixel wie `ImageData`: RGBA,
 * zeilenweise von oben links.
 */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Ecken im Uhrzeigersinn: oben links, oben rechts, unten rechts, unten links */
export type Corners = [Point, Point, Point, Point];

/** Längste Seite eines Scans in Pixeln (reicht für Texterkennung, bleibt unter der Canvas-Grenze von iOS) */
export const MAX_SIDE = 2200;

export function makePixels(width: number, height: number): Pixels {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

/** Ecken mit 4 % Rand (Startwert, bevor Tom die Griffe zieht) */
export function defaultCorners(width: number, height: number): Corners {
  const mx = width * 0.04;
  const my = height * 0.04;
  return [
    { x: mx, y: my },
    { x: width - mx, y: my },
    { x: width - mx, y: height - my },
    { x: mx, y: height - my },
  ];
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Zielgröße aus den Kantenlängen (die längere von zwei gegenüberliegenden Kanten), lange Seite höchstens 2200 */
export function autoOutputSize(c: Corners, maxSide = MAX_SIDE): { width: number; height: number } {
  const w = Math.max(dist(c[0], c[1]), dist(c[3], c[2]));
  const h = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
  const scale = Math.min(1, maxSide / Math.max(w, h, 1));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** Konvexes Viereck ohne Überkreuzung (alle Knicke in dieselbe Richtung) */
export function isConvexQuad(c: Corners): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = c[i] as Point;
    const b = c[(i + 1) % 4] as Point;
    const d = c[(i + 2) % 4] as Point;
    const cross = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x);
    if (cross === 0) return false;
    const s = Math.sign(cross);
    if (sign !== 0 && s !== sign) return false;
    sign = s;
  }
  return true;
}

/**
 * Abbildung Einheitsquadrat → Viereck (Projektion nach Heckbert): (0,0) → oben links, (1,0) → oben rechts,
 * (1,1) → unten rechts, (0,1) → unten links.
 */
function squareToQuad(c: Corners) {
  const [p0, p1, p2, p3] = c;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let h = 0;
  if (dx3 !== 0 || dy3 !== 0) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;
  return (u: number, v: number): Point => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
  };
}

/**
 * Entzerren: Das Viereck `corners` (in Pixeln, Kanten des Bildes = 0 bzw. Breite/Höhe) wird zu einem Rechteck der
 * Größe outWidth × outHeight. Jeder Zielpunkt wird im Original bilinear abgetastet.
 */
export function warpPerspective(
  src: Pixels,
  corners: Corners,
  outWidth: number,
  outHeight: number,
): Pixels {
  const out = makePixels(outWidth, outHeight);
  const map = squareToQuad(corners);
  const { data: s, width: sw, height: sh } = src;
  const d = out.data;
  for (let j = 0; j < outHeight; j++) {
    const v = (j + 0.5) / outHeight;
    for (let i = 0; i < outWidth; i++) {
      const p = map((i + 0.5) / outWidth, v);
      // Pixelmitte: Pixel k reicht von k bis k+1
      const x = Math.min(Math.max(p.x - 0.5, 0), sw - 1);
      const y = Math.min(Math.max(p.y - 0.5, 0), sh - 1);
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.min(x0 + 1, sw - 1);
      const y1 = Math.min(y0 + 1, sh - 1);
      const fx = x - x0;
      const fy = y - y0;
      const o = (j * outWidth + i) * 4;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const top = (s[i00 + ch] as number) * (1 - fx) + (s[i10 + ch] as number) * fx;
        const bottom = (s[i01 + ch] as number) * (1 - fx) + (s[i11 + ch] as number) * fx;
        d[o + ch] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return out;
}

/** Um 90° im Uhrzeigersinn drehen, `times` Mal (4 = unverändert) */
export function rotate90(src: Pixels, times: number): Pixels {
  const t = ((times % 4) + 4) % 4;
  if (t === 0)
    return { data: new Uint8ClampedArray(src.data), width: src.width, height: src.height };
  const { width: w, height: h, data: s } = src;
  const out = t === 2 ? makePixels(w, h) : makePixels(h, w);
  const d = out.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx: number;
      let ny: number;
      if (t === 1) {
        nx = h - 1 - y;
        ny = x;
      } else if (t === 2) {
        nx = w - 1 - x;
        ny = h - 1 - y;
      } else {
        nx = y;
        ny = w - 1 - x;
      }
      const si = (y * w + x) * 4;
      const di = (ny * out.width + nx) * 4;
      d[di] = s[si] as number;
      d[di + 1] = s[si + 1] as number;
      d[di + 2] = s[si + 2] as number;
      d[di + 3] = s[si + 3] as number;
    }
  }
  return out;
}

const luma = (d: Uint8ClampedArray, i: number) =>
  0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number);

/** Graustufen (Helligkeit wie beim Fernsehen gewichtet), Deckkraft voll */
export function grayscale(src: Pixels): Pixels {
  const out = makePixels(src.width, src.height);
  for (let i = 0; i < src.data.length; i += 4) {
    const g = luma(src.data, i);
    out.data[i] = g;
    out.data[i + 1] = g;
    out.data[i + 2] = g;
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * Schwarzweiß mit lokalem Schwellwert (Verfahren nach Bradley): Ein Pixel wird schwarz, wenn es um `offset` dunkler
 * ist als der Durchschnitt seiner Umgebung. So bleibt Text auch bei Schatten und Verlauf lesbar, wo ein fester
 * Schwellwert ganze Bereiche schwärzen würde. Der Durchschnitt kommt aus einem Integralbild (schnell).
 */
export function adaptiveBlackWhite(src: Pixels, windowSize?: number, offset = 0.15): Pixels {
  const { width: w, height: h } = src;
  const win = windowSize ?? Math.max(15, Math.round(Math.min(w, h) / 16) | 1);
  const half = Math.floor(win / 2);
  // Ganzzahlig, damit es auch bei 2200 × 1600 Pixeln sparsam bleibt (Summe passt in 32 Bit)
  const gray = new Uint8ClampedArray(w * h);
  for (let p = 0; p < w * h; p++) gray[p] = luma(src.data, p * 4);
  // Integralbild mit einer Nullzeile/-spalte vorweg
  const iw = w + 1;
  const integral = new Uint32Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x] as number;
      integral[(y + 1) * iw + x + 1] = (integral[y * iw + x + 1] as number) + row;
    }
  }
  const out = makePixels(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(w, x + half + 1);
      const sum =
        (integral[y1 * iw + x1] as number) -
        (integral[y0 * iw + x1] as number) -
        (integral[y1 * iw + x0] as number) +
        (integral[y0 * iw + x0] as number);
      const count = (x1 - x0) * (y1 - y0);
      const v = (gray[y * w + x] as number) * count < sum * (1 - offset) ? 0 : 255;
      const o = (y * w + x) * 4;
      out.data[o] = v;
      out.data[o + 1] = v;
      out.data[o + 2] = v;
      out.data[o + 3] = 255;
    }
  }
  return out;
}

/** Ecken von relativen Werten (0 bis 1) in Pixel umrechnen */
export function toPixelCorners(c: Corners, width: number, height: number): Corners {
  return c.map((p) => ({ x: p.x * width, y: p.y * height })) as Corners;
}
