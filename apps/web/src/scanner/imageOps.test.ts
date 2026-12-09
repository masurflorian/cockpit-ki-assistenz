import { describe, expect, it } from "vitest";
import {
  adaptiveBlackWhite,
  autoOutputSize,
  type Corners,
  defaultCorners,
  grayscale,
  isConvexQuad,
  makePixels,
  type Pixels,
  rotate90,
  warpPerspective,
} from "./imageOps";

/** Bild aus einer Funktion (x, y) → Grauwert */
function image(width: number, height: number, f: (x: number, y: number) => number): Pixels {
  const p = makePixels(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = f(x, y);
      p.data[i] = v;
      p.data[i + 1] = v;
      p.data[i + 2] = v;
      p.data[i + 3] = 255;
    }
  }
  return p;
}
const at = (p: Pixels, x: number, y: number) => p.data[(y * p.width + x) * 4] as number;

/** Schachbrett mit Feldern von 10 Pixeln */
const board = (w: number, h: number) =>
  image(w, h, (x, y) => ((Math.floor(x / 10) + Math.floor(y / 10)) % 2 === 0 ? 255 : 0));

describe("Scanner: Bildfunktionen", () => {
  it("Entzerren mit Ecken auf dem ganzen Bild ändert nichts", () => {
    const src = board(40, 30);
    const full: Corners = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 30 },
      { x: 0, y: 30 },
    ];
    const out = warpPerspective(src, full, 40, 30);
    expect([...out.data]).toEqual([...src.data]);
  });

  it("Entzerren: bekannter Ausschnitt landet an bekannter Stelle", () => {
    const src = board(100, 100);
    // Ausschnitt 20..60 × 10..50 auf 40 × 40: Feld (2,1) ist schwarz, (3,1) weiß
    const out = warpPerspective(
      src,
      [
        { x: 20, y: 10 },
        { x: 60, y: 10 },
        { x: 60, y: 50 },
        { x: 20, y: 50 },
      ],
      40,
      40,
    );
    expect(at(out, 5, 5)).toBe(at(src, 25, 15));
    expect(at(out, 15, 5)).toBe(at(src, 35, 15));
    expect(at(out, 35, 35)).toBe(at(src, 55, 45));
  });

  it("Entzerren einer Perspektive: das Trapez wird wieder zum Rechteck", () => {
    // Weißes Blatt (Trapez, oben schmaler) auf schwarzem Grund
    const inside = (x: number, y: number) => {
      const t = (y - 20) / 60; // 0 oben, 1 unten
      const left = 30 - 15 * t;
      const right = 70 + 15 * t;
      return y >= 20 && y <= 80 && x >= left && x <= right;
    };
    const src = image(100, 100, (x, y) => (inside(x + 0.5, y + 0.5) ? 255 : 0));
    const out = warpPerspective(
      src,
      [
        { x: 30, y: 20 },
        { x: 70, y: 20 },
        { x: 85, y: 80 },
        { x: 15, y: 80 },
      ],
      50,
      60,
    );
    // Innen fast überall weiß (Ränder ausgenommen)
    let white = 0;
    for (let y = 2; y < 58; y++) for (let x = 2; x < 48; x++) if (at(out, x, y) > 200) white++;
    expect(white / (56 * 46)).toBeGreaterThan(0.98);
  });

  it("viermal drehen ergibt das Original; einmal tauscht Breite und Höhe", () => {
    const src = image(5, 3, (x, y) => x * 10 + y);
    const once = rotate90(src, 1);
    expect([once.width, once.height]).toEqual([3, 5]);
    // oben links wandert nach oben rechts
    expect(at(once, 2, 0)).toBe(at(src, 0, 0));
    let r = src;
    for (let i = 0; i < 4; i++) r = rotate90(r, 1);
    expect([...r.data]).toEqual([...src.data]);
    expect([...rotate90(src, 2).data]).toEqual([...rotate90(rotate90(src, 1), 1).data]);
  });

  it("Graustufen gewichten die Farben", () => {
    const p = makePixels(1, 1);
    p.data.set([255, 0, 0, 255]);
    expect(grayscale(p).data[0]).toBe(76);
  });

  it("Schwarzweiß: dunkler Balken wird schwarz, Rand bleibt weiß", () => {
    const src = image(80, 40, (x, y) => (x >= 30 && x < 34 && y >= 5 && y < 35 ? 40 : 230));
    const bw = adaptiveBlackWhite(src);
    expect(at(bw, 31, 20)).toBe(0);
    expect(at(bw, 5, 5)).toBe(255);
    expect(at(bw, 70, 35)).toBe(255);
  });

  it("Schwarzweiß: Text im Schatten bleibt lesbar (fester Schwellwert würde ihn verlieren)", () => {
    // Papier mit Verlauf von hell (links) nach dunkel (rechts), Text jeweils 60 dunkler als die Umgebung
    const paper = (x: number) => 240 - x * 1.5;
    const ink = (x: number, y: number) => (x % 20 < 3 && y > 10 && y < 30 ? 60 : 0);
    const src = image(120, 40, (x, y) => paper(x) - ink(x, y));
    const bw = adaptiveBlackWhite(src, 15);
    expect(at(bw, 101, 20)).toBe(0); // Strich im Schatten
    expect(at(bw, 110, 20)).toBe(255); // Papier im Schatten
    expect(at(bw, 1, 20)).toBe(0);
    expect(at(bw, 10, 20)).toBe(255);
  });

  it("Zielgröße aus den Kanten, lange Seite höchstens 2200", () => {
    expect(
      autoOutputSize([
        { x: 0, y: 0 },
        { x: 210, y: 0 },
        { x: 210, y: 297 },
        { x: 0, y: 297 },
      ]),
    ).toEqual({ width: 210, height: 297 });
    const big = autoOutputSize([
      { x: 0, y: 0 },
      { x: 2100, y: 0 },
      { x: 2100, y: 2970 },
      { x: 0, y: 2970 },
    ]);
    expect(big.height).toBe(2200);
    expect(big.width).toBe(1556);
  });

  it("Startecken mit 4 % Rand; überkreuzte Ecken werden erkannt", () => {
    const c = defaultCorners(100, 200);
    expect(c[0]).toEqual({ x: 4, y: 8 });
    expect(c[2]).toEqual({ x: 96, y: 192 });
    expect(isConvexQuad(c)).toBe(true);
    const crossed: Corners = [c[0], c[2], c[1], c[3]];
    expect(isConvexQuad(crossed)).toBe(false);
    const flat: Corners = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
    ];
    expect(isConvexQuad(flat)).toBe(false);
  });
});
