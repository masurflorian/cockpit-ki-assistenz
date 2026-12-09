import { afterEach, describe, expect, it, vi } from "vitest";
import { viewportGap } from "./viewport";

const set = (standalone: boolean, screenH: number, innerH: number, portrait = true) => {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches:
      (q === "(display-mode: standalone)" && standalone) ||
      (q === "(orientation: portrait)" && portrait),
  }));
  vi.stubGlobal("screen", { width: 402, height: screenH });
  vi.stubGlobal("innerHeight", innerH);
};

afterEach(() => vi.unstubAllGlobals());

describe("Lücke unten in der iOS-App", () => {
  it("misst Bildschirm minus Fenster (iPhone: 874 − 812 = 62)", () => {
    set(true, 874, 812);
    expect(viewportGap()).toBe(62);
  });
  it("ist im Browser, im Querformat und bei unplausiblen Werten 0", () => {
    set(false, 874, 700);
    expect(viewportGap()).toBe(0);
    set(true, 874, 812, false);
    expect(viewportGap()).toBe(0);
    set(true, 874, 500);
    expect(viewportGap()).toBe(0);
  });
});
