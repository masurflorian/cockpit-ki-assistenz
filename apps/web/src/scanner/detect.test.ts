import { describe, expect, it } from "vitest";
import { detectSheet } from "./detect";
import { CASES, cornerError, H, rect, scene, W } from "./detectScenes";
import type { Pixels } from "./imageOps";

describe("Scanner Stufe B (Messung): Blatterkennung ohne Bibliothek", () => {
  for (const c of CASES) {
    it(`${c.name}: ${c.truth ? "Ecken auf 2 % genau" : "kein Blatt"}`, () => {
      const d = detectSheet(c.img);
      if (c.truth) expect(cornerError(d.corners, c.truth, W, H)).toBeLessThan(0.02);
      else expect(d.corners).toBeNull();
    });
  }

  it("Weiß auf Weiß: kein Blatt (zu wenig Unterschied)", () => {
    const d = detectSheet(scene(W, H, rect(340, 120, 940, 860), { table: 215 }));
    expect(d.corners).toBeNull();
  });

  it("zu dunkel: Helligkeit niedrig", () => {
    const light = detectSheet(CASES[0]?.img as Pixels);
    const dark = detectSheet(scene(W, H, rect(340, 120, 940, 860), { gain: 0.18 }));
    expect(light.brightness).toBeGreaterThan(100);
    expect(dark.brightness).toBeLessThan(35);
  });

  it("unscharf: Schärfemaß deutlich niedriger", () => {
    const sharp = detectSheet(CASES[0]?.img as Pixels);
    const soft = detectSheet(scene(W, H, rect(340, 120, 940, 860), { blur: 2 }));
    expect(soft.sharpness).toBeLessThan(sharp.sharpness * 0.4);
  });

  it("schnell genug für Live-Erkennung: ein 1080p-Bild deutlich unter 60 ms (Mac: ca. 3 ms)", () => {
    const frame = scene(1920, 1080, rect(620, 130, 1290, 960));
    for (let i = 0; i < 3; i++) detectSheet(frame);
    const n = 10;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) detectSheet(frame);
    expect((performance.now() - t0) / n).toBeLessThan(60);
  });
});
