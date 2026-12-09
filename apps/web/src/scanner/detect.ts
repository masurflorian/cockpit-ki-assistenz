import type { Corners, Pixels, Point } from "./imageOps";

/**
 * Blatterkennung ohne Bibliothek (Messung für Stufe B, Weg 1): Bild auf ca. 320 px verkleinern, Graustufen,
 * weichzeichnen, helles Blatt vom dunklen Untergrund trennen (Schwellwert nach Otsu), größte zusammenhängende
 * Fläche nehmen, deren konvexe Hülle bilden und darin das Viereck mit der größten Fläche suchen. Dazu Schärfe
 * (Varianz des Laplace-Filters) und Helligkeit. Rein auf Pixeln, damit es ohne Kamera testbar ist.
 *
 * Noch nicht in der Oberfläche eingebunden: Stufe B wird erst nach Toms Wahl gebaut.
 */

export interface Detection {
  /** relativ (0 bis 1) zum Eingabebild; null = kein Blatt erkannt */
  corners: Corners | null;
  /** Varianz des Laplace-Filters auf dem verkleinerten Bild (höher = schärfer) */
  sharpness: number;
  /** mittlere Helligkeit 0 bis 255 */
  brightness: number;
}

export const DETECT_SIDE = 320;
/** Kleinste Blattfläche relativ zum Bild */
const MIN_AREA = 0.12;
/** So viel des Vierecks muss die erkannte Fläche füllen (sonst ist es kein Blatt) */
const MIN_FILL = 0.82;
/** Mindestunterschied der Helligkeit zwischen Blatt und Untergrund (0 bis 255) */
const MIN_CONTRAST = 45;

/** Verkleinern mit Flächenmittel (Box), direkt in Graustufen */
export function downscaleGray(
  src: Pixels,
  side = DETECT_SIDE,
): { g: Float32Array; w: number; h: number } {
  const scale = Math.min(1, side / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const g = new Float32Array(w * h);
  const sx = src.width / w;
  const sy = src.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let sum = 0;
      let n = 0;
      // Bei starker Verkleinerung nur jede zweite Zeile/Spalte (reicht für die Erkennung, halbiert die Zeit)
      const step = sx > 4 ? 2 : 1;
      for (let yy = y0; yy < y1; yy += step) {
        for (let xx = x0; xx < x1; xx += step) {
          const i = (yy * src.width + xx) * 4;
          sum +=
            0.299 * (src.data[i] as number) +
            0.587 * (src.data[i + 1] as number) +
            0.114 * (src.data[i + 2] as number);
          n++;
        }
      }
      g[y * w + x] = sum / n;
    }
  }
  return { g, w, h };
}

function boxBlur(g: Float32Array, w: number, h: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = g[y * w + Math.max(0, x - 1)] as number;
      const b = g[y * w + x] as number;
      const c = g[y * w + Math.min(w - 1, x + 1)] as number;
      tmp[y * w + x] = (a + b + c) / 3;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = tmp[Math.max(0, y - 1) * w + x] as number;
      const b = tmp[y * w + x] as number;
      const c = tmp[Math.min(h - 1, y + 1) * w + x] as number;
      out[y * w + x] = (a + b + c) / 3;
    }
  }
  return out;
}

/** Schwellwert, der Hell und Dunkel am besten trennt (Otsu) */
function otsu(g: Float32Array): number {
  const hist = new Float64Array(256);
  for (const v of g) {
    const bin = Math.min(255, Math.max(0, Math.round(v)));
    hist[bin] = (hist[bin] as number) + 1;
  }
  const total = g.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * (hist[i] as number);
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t] as number;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * (hist[t] as number);
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Größte zusammenhängende helle Fläche (4er-Nachbarschaft); Rückgabe: Randpunkte und Pixelzahl */
function largestBlob(mask: Uint8Array, w: number, h: number): { points: Point[]; area: number } {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let bestArea = 0;
  let bestLabel = 0;
  let next = 1;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || label[start]) continue;
    let top = 0;
    stack[top++] = start;
    label[start] = next;
    let area = 0;
    while (top > 0) {
      const p = stack[--top] as number;
      area++;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0 && mask[p - 1] && !label[p - 1]) {
        label[p - 1] = next;
        stack[top++] = p - 1;
      }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) {
        label[p + 1] = next;
        stack[top++] = p + 1;
      }
      if (y > 0 && mask[p - w] && !label[p - w]) {
        label[p - w] = next;
        stack[top++] = p - w;
      }
      if (y < h - 1 && mask[p + w] && !label[p + w]) {
        label[p + w] = next;
        stack[top++] = p + w;
      }
    }
    if (area > bestArea) {
      bestArea = area;
      bestLabel = next;
    }
    next++;
  }
  // Randpunkte: je Zeile der linke und rechte Rand der Fläche (reicht für die konvexe Hülle)
  const points: Point[] = [];
  for (let y = 0; y < h; y++) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < w; x++) {
      if (label[y * w + x] === bestLabel) {
        if (left < 0) left = x;
        right = x;
      }
    }
    if (left >= 0)
      points.push(
        { x: left, y },
        { x: right + 1, y },
        { x: left, y: y + 1 },
        { x: right + 1, y: y + 1 },
      );
  }
  return { points, area: bestArea };
}

const cross = (o: Point, a: Point, b: Point) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Konvexe Hülle (Andrew), gegen den Uhrzeigersinn in Bildkoordinaten */
function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower.at(-2) as Point, lower.at(-1) as Point, q) <= 0)
      lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (const q of p.reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2) as Point, upper.at(-1) as Point, q) <= 0)
      upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

const triArea = (a: Point, b: Point, c: Point) => Math.abs(cross(a, b, c)) / 2;

/** Viereck mit größter Fläche aus Hüllpunkten (für jede Diagonale die besten zwei Gegenecken) */
function maxQuad(h: Point[]): { quad: Point[]; area: number } | null {
  // Hülle ausdünnen, damit die Suche schnell bleibt
  const step = Math.max(1, Math.ceil(h.length / 64));
  const p = h.filter((_, i) => i % step === 0);
  const n = p.length;
  if (n < 4) return null;
  let best: { quad: Point[]; area: number } | null = null;
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      const a = p[i] as Point;
      const c = p[k] as Point;
      let bestJ = -1;
      let areaJ = 0;
      for (let j = i + 1; j < k; j++) {
        const t = triArea(a, p[j] as Point, c);
        if (t > areaJ) {
          areaJ = t;
          bestJ = j;
        }
      }
      let bestL = -1;
      let areaL = 0;
      for (let l = k + 1; l < i + n; l++) {
        const t = triArea(c, p[l % n] as Point, a);
        if (t > areaL) {
          areaL = t;
          bestL = l % n;
        }
      }
      if (bestJ < 0 || bestL < 0) continue;
      const area = areaJ + areaL;
      if (!best || area > best.area)
        best = { quad: [a, p[bestJ] as Point, c, p[bestL] as Point], area };
    }
  }
  return best;
}

/** Ecken in die Reihenfolge oben links, oben rechts, unten rechts, unten links bringen */
function order(q: Point[]): Corners {
  const cx = q.reduce((s, p) => s + p.x, 0) / q.length;
  const cy = q.reduce((s, p) => s + p.y, 0) / q.length;
  const byAngle = [...q].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  // Start bei der Ecke mit kleinster Summe x + y (oben links), dann im Uhrzeigersinn (Bild: y nach unten)
  const start = byAngle.reduce(
    (bi, p, i, arr) => (p.x + p.y < (arr[bi] as Point).x + (arr[bi] as Point).y ? i : bi),
    0,
  );
  return [0, 1, 2, 3].map((i) => byAngle[(start + i) % 4]) as Corners;
}

function laplaceVariance(g: Float32Array, w: number, h: number): number {
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v =
        (g[i - 1] as number) +
        (g[i + 1] as number) +
        (g[i - w] as number) +
        (g[i + w] as number) -
        4 * (g[i] as number);
      sum += v;
      sum2 += v * v;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

export function detectSheet(src: Pixels): Detection {
  const { g, w, h } = downscaleGray(src);
  let brightness = 0;
  for (const v of g) brightness += v;
  brightness /= g.length;
  const sharpness = laplaceVariance(g, w, h);
  const blurred = boxBlur(g, w, h);
  const t = otsu(blurred);
  const mask = new Uint8Array(w * h);
  let bright = 0;
  let sumBright = 0;
  let sumDark = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = blurred[i] as number;
    if (v > t) {
      mask[i] = 1;
      bright++;
      sumBright += v;
    } else sumDark += v;
  }
  // Zu wenig Unterschied zwischen Blatt und Untergrund (z. B. Weiß auf Weiß, Verlauf an der Wand)
  const contrast = sumBright / Math.max(1, bright) - sumDark / Math.max(1, w * h - bright);
  // Fast alles gleich hell (leerer Tisch, Wand): kein Blatt
  const none: Detection = { corners: null, sharpness, brightness };
  if (bright < w * h * MIN_AREA || bright > w * h * 0.97 || contrast < MIN_CONTRAST) return none;
  const blob = largestBlob(mask, w, h);
  if (blob.area < w * h * MIN_AREA) return none;
  const quad = maxQuad(hull(blob.points));
  if (!quad || quad.area < w * h * MIN_AREA || blob.area / quad.area < MIN_FILL) return none;
  // Liegen drei Ecken am Bildrand, ist es eher ein heller Bildteil als ein Blatt
  const onBorder = quad.quad.filter((p) => p.x <= 1 || p.y <= 1 || p.x >= w - 1 || p.y >= h - 1);
  if (onBorder.length >= 3) return none;
  const corners = order(quad.quad).map((p) => ({ x: p.x / w, y: p.y / h })) as Corners;
  return { corners, sharpness, brightness };
}
