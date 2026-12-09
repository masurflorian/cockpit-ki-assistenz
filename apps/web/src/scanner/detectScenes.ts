import type { Corners, Pixels, Point } from "./imageOps";
import { makePixels } from "./imageOps";

/** Künstliche Kamerabilder für Tests und Messung der Blatterkennung (erfundene Inhalte, kein echtes Dokument) */

/** Zufall mit festem Startwert, damit die Testbilder immer gleich sind */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const inside = (q: Corners, x: number, y: number) => {
  for (let i = 0; i < 4; i++) {
    const a = q[i] as Point;
    const b = q[(i + 1) % 4] as Point;
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
  }
  return true;
};

/**
 * Szene: dunkler Tisch mit Rauschen, helles Blatt (Viereck in Pixeln, im Uhrzeigersinn) mit Textzeilen.
 * `paper(x)` erlaubt einen Schatten-Verlauf über das Blatt, `gain` dunkelt alles ab.
 */
export function scene(
  w: number,
  h: number,
  sheet: Corners | null,
  opts: {
    paper?: (x: number, y: number) => number;
    table?: number;
    gain?: number;
    blur?: number;
  } = {},
): Pixels {
  const p = makePixels(w, h);
  const r = rng(42);
  const gain = opts.gain ?? 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = (opts.table ?? 45) + (r() - 0.5) * 16;
      if (sheet && inside(sheet, x + 0.5, y + 0.5)) {
        v = opts.paper ? opts.paper(x, y) : 232;
        // Textzeilen: alle 28 px eine dunkle Zeile mit Lücken
        if (y % 28 < 5 && x % 50 < 38) v -= 150;
        v += (r() - 0.5) * 8;
      }
      const i = (y * w + x) * 4;
      const c = Math.max(0, Math.min(255, v * gain));
      p.data[i] = c;
      p.data[i + 1] = c;
      p.data[i + 2] = c;
      p.data[i + 3] = 255;
    }
  }
  if (opts.blur) for (let k = 0; k < opts.blur; k++) boxBlurInPlace(p, 6);
  return p;
}

/** Weichzeichnen in beide Richtungen (wie ein unscharfes Kamerabild) */
function boxBlurInPlace(p: Pixels, r: number) {
  const { width: w, height: h, data } = p;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ] as const) {
    const src = new Uint8ClampedArray(data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        let n = 0;
        for (let k = -r; k <= r; k++) {
          const xx = Math.min(w - 1, Math.max(0, x + k * dx));
          const yy = Math.min(h - 1, Math.max(0, y + k * dy));
          s += src[(yy * w + xx) * 4] as number;
          n++;
        }
        const v = s / n;
        const i = (y * w + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
    }
  }
}

export const rect = (x0: number, y0: number, x1: number, y1: number): Corners => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

export const rotated = (cx: number, cy: number, hw: number, hh: number, deg: number): Corners => {
  const a = (deg * Math.PI) / 180;
  const pt = (dx: number, dy: number) => ({
    x: cx + dx * Math.cos(a) - dy * Math.sin(a),
    y: cy + dx * Math.sin(a) + dy * Math.cos(a),
  });
  return [pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh)];
};

/** Größter Eckfehler relativ zur Bilddiagonale */
export function cornerError(found: Corners | null, truth: Corners, w: number, h: number): number {
  if (!found) return Number.POSITIVE_INFINITY;
  const diag = Math.hypot(w, h);
  return Math.max(
    ...found.map(
      (p, i) => Math.hypot(p.x * w - (truth[i] as Point).x, p.y * h - (truth[i] as Point).y) / diag,
    ),
  );
}

export const W = 1280;
export const H = 960;

export const CASES: { name: string; truth: Corners | null; img: Pixels }[] = [
  { name: "gerade", truth: rect(340, 120, 940, 860), img: scene(W, H, rect(340, 120, 940, 860)) },
  {
    name: "gedreht 15°",
    truth: rotated(640, 480, 290, 380, 15),
    img: scene(W, H, rotated(640, 480, 290, 380, 15)),
  },
  {
    name: "Perspektive",
    truth: [
      { x: 430, y: 140 },
      { x: 850, y: 160 },
      { x: 1010, y: 860 },
      { x: 270, y: 840 },
    ],
    img: scene(W, H, [
      { x: 430, y: 140 },
      { x: 850, y: 160 },
      { x: 1010, y: 860 },
      { x: 270, y: 840 },
    ]),
  },
  {
    name: "Schatten",
    truth: rotated(640, 480, 300, 390, -8),
    img: scene(W, H, rotated(640, 480, 300, 390, -8), { paper: (x) => 240 - (x / W) * 110 }),
  },
  { name: "leerer Tisch", truth: null, img: scene(W, H, null) },
];
