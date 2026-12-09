import { describe, expect, it } from "vitest";
import type { Approvals } from "../api";
import { APPROVAL_GROUPS, groupLevel, withGroupLevel } from "./Ich";

const tools = [
  { name: "todo_anlegen", category: "intern" },
  { name: "termin_anlegen", category: "intern" },
  { name: "einkauf_hinzufuegen", category: "intern" },
  { name: "todo_loeschen", category: "destruktiv" },
  { name: "liste_loeschen", category: "destruktiv" },
];
const base: Approvals = {
  destruktiv: "bestaetigen",
  aussenwirkung: "bestaetigen",
  struktur: "bestaetigen",
  tools: {},
};
const group = (key: string) =>
  APPROVAL_GROUPS.find((g) => g.key === key) as (typeof APPROVAL_GROUPS)[number];

describe("Freigabe-Gruppen", () => {
  it("Standard: Anlegen einfach tun, Löschen vorher fragen", () => {
    expect(groupLevel(group("termine"), base, tools)).toBe("automatisch");
    expect(groupLevel(group("loeschen"), base, tools)).toBe("bestaetigen");
  });

  it("eine Gruppe stellt alle ihre Werkzeuge um, andere bleiben unberührt", () => {
    const next = withGroupLevel(group("termine"), base, tools, "gesperrt");
    expect(next.tools).toEqual({ todo_anlegen: "gesperrt", termin_anlegen: "gesperrt" });
    expect(groupLevel(group("einkauf"), next, tools)).toBe("automatisch");
    expect(withGroupLevel(group("termine"), next, tools, "automatisch").tools).toEqual({});
  });

  it("verschieden eingestellt: es zählt die strengste Stufe; die Kategorie räumt Einzelwerte weg", () => {
    const mixed = { ...base, tools: { liste_loeschen: "gesperrt" as const } };
    expect(groupLevel(group("loeschen"), mixed, tools)).toBe("gesperrt");
    const next = withGroupLevel(group("loeschen"), mixed, tools, "automatisch");
    expect(next).toMatchObject({ destruktiv: "automatisch", tools: {} });
  });
});
