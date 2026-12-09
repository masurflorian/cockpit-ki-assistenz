import { describe, expect, it } from "vitest";
import { registerStaysOpen, shouldCloseSheet, shouldOpenRegister } from "./gestures";

describe("Wischgesten: Schwellen laut Design", () => {
  it("Chat schließt bei mehr als 30 % der Höhe oder schnellem Wischen", () => {
    expect(shouldCloseSheet(100, 800, 0)).toBe(false); // 12 % und langsam: zurückfedern
    expect(shouldCloseSheet(241, 800, 0)).toBe(true); // über 30 %
    expect(shouldCloseSheet(40, 800, 0.9)).toBe(true); // schnell (über 800 pt/s)
    expect(shouldCloseSheet(40, 800, 0.7)).toBe(false);
  });

  it("Register öffnet ab 40 % oder schnellem Wischen", () => {
    expect(shouldOpenRegister(0.3, 0.1)).toBe(false);
    expect(shouldOpenRegister(0.41, 0)).toBe(true);
    expect(shouldOpenRegister(0.1, 0.6)).toBe(true); // schnell (über 500 pt/s)
  });

  it("Register bleibt beim Zuwischen nur offen, wenn wenig gezogen wurde und es nicht schnell war", () => {
    expect(registerStaysOpen("close", 0.9, 0)).toBe(true); // kaum gezogen
    expect(registerStaysOpen("close", 0.5, 0)).toBe(false); // mehr als 40 % zugezogen
    expect(registerStaysOpen("close", 0.9, -0.6)).toBe(false); // schnell zum Schließen gewischt
    expect(registerStaysOpen("open", 0.5, 0)).toBe(true);
    expect(registerStaysOpen("open", 0.2, 0)).toBe(false);
  });
});
