import { describe, expect, it } from "vitest";
import { DEFAULTS } from "../settings.js";
import { decideApproval, withMailTaint } from "./approval.js";

const auto = { ...DEFAULTS.approvals, struktur: "automatisch" as const };
// Derzeit hat kein Werkzeug die Kategorie „struktur“; die Regeln gelten weiter für spätere
const TOOL_CATEGORIES = { aufbau_aendern: "struktur" } as const;

describe("Freigabe der Kategorie „struktur“", () => {
  it("fragt standardmäßig", () => {
    expect(decideApproval("aufbau_aendern", TOOL_CATEGORIES, DEFAULTS.approvals)).toMatchObject({
      type: "user-approval",
    });
  });

  it("ein Einzelwert „automatisch“ lässt das Werkzeug laufen, auch gegen den Gesamtwert", () => {
    const one = { ...DEFAULTS.approvals, tools: { aufbau_aendern: "automatisch" as const } };
    expect(decideApproval("aufbau_aendern", TOOL_CATEGORIES, one)).toBe("not-applicable");
    expect(decideApproval("aufbau_aendern", TOOL_CATEGORIES, auto)).toBe("not-applicable");
  });

  it("nach gelesener Mail fragt struktur immer", () => {
    const status = decideApproval("aufbau_aendern", TOOL_CATEGORIES, auto);
    expect(status).toBe("not-applicable");
    expect(withMailTaint(status, "struktur", true, "aufbau_aendern")).toMatchObject({
      type: "user-approval",
    });
    expect(withMailTaint(status, "struktur", false, "aufbau_aendern")).toBe("not-applicable");
  });

  it("Werte ohne das neue Feld gelten weiter (alte Einstellungen)", async () => {
    const { settingSchemas } = await import("../settings.js");
    const old = settingSchemas.approvals.parse({
      destruktiv: "automatisch",
      aussenwirkung: "bestaetigen",
      tools: {},
    });
    expect(old.struktur).toBe("bestaetigen");
  });
});

describe("Freigabe-Stufe „gesperrt“ (Nie)", () => {
  const cats = {
    todo_anlegen: "intern",
    liste_loeschen: "destruktiv",
    mail_senden: "aussenwirkung",
  } as const;
  it("sperrt einzelne interne Aktionen und ganze Kategorien", () => {
    const one = { ...DEFAULTS.approvals, tools: { todo_anlegen: "gesperrt" as const } };
    expect(decideApproval("todo_anlegen", cats, one)).toMatchObject({ type: "denied" });
    const all = { ...DEFAULTS.approvals, destruktiv: "gesperrt" as const };
    expect(decideApproval("liste_loeschen", cats, all)).toMatchObject({ type: "denied" });
    expect(decideApproval("mail_senden", cats, all)).toMatchObject({ type: "user-approval" });
  });
});
