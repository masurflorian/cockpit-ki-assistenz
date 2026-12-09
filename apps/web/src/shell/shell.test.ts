import { describe, expect, it } from "vitest";
import { swipeTarget } from "../App";
import { swipeDirection } from "./swipe";
import { topicOf } from "./topics";

describe("Wischen", () => {
  it("zählt nur deutlich waagrechte Bewegungen ab 60 px", () => {
    expect(swipeDirection(-59, 0)).toBeNull();
    expect(swipeDirection(-60, 0)).toBe(1);
    expect(swipeDirection(80, 0)).toBe(-1);
    expect(swipeDirection(-80, 70)).toBeNull(); // eher senkrecht: Scrollen
  });

  it("erst zwischen den Reitern, am Rand zum Nachbarthema", () => {
    expect(swipeTarget("/buero", 1)).toBe("/buero/mails");
    expect(swipeTarget("/buero/finanzen", 1)).toBe("/kalender");
    expect(swipeTarget("/buero/dokumente", -1)).toBeNull();
    expect(swipeTarget("/", 1)).toBe("/essen/einkauf");
    expect(swipeTarget("/listen", -1)).toBe("/essen/rezepte");
    expect(swipeTarget("/listen", 1)).toBe("/listen/notizen");
    expect(swipeTarget("/listen/notizen", 1)).toBe("/listen/eigene");
    expect(swipeTarget("/listen/eigene", 1)).toBeNull();
    expect(swipeTarget("/essen/rezepte", 1)).toBe("/listen/todos");
    expect(swipeTarget("/dokument/d1", 1)).toBeNull(); // Unterseiten wischen nicht
  });

  it("ordnet Adressen den Themen zu", () => {
    expect(topicOf("/")).toBe("home");
    expect(topicOf("/essen/woche")).toBe("essen");
    expect(topicOf("/ich/freigaben")).toBeNull();
  });
});
