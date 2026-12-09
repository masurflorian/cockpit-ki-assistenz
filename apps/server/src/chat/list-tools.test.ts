import { describe, expect, it } from "vitest";
import { DEFAULTS } from "../settings.js";
import { testApp } from "../test-helpers.js";
import { decideApproval } from "./approval.js";
import { buildTools, TOOL_CATEGORIES } from "./tools.js";

// Nur erfundene Listen und Notizen
async function setup() {
  const ctx = await testApp();
  const tools = buildTools({
    services: ctx.services,
    db: ctx.db,
    sessionId: "s1",
    taint: { mail: false },
  });
  // biome-ignore lint/suspicious/noExplicitAny: Werkzeuge direkt aufrufen
  const run = async (name: keyof typeof tools, input: unknown): Promise<any> =>
    // biome-ignore lint/suspicious/noExplicitAny: siehe oben
    (tools[name] as any).execute(input, { toolCallId: "t", messages: [] });
  const lastLog = () => ctx.services.activity.list()[0]?.id as string;
  return { ...ctx, run, lastLog };
}

describe("Listen", () => {
  it("anlegen mit Einträgen, abhaken, auflisten; offene zuerst", async () => {
    const { run } = await setup();
    const l = await run("liste_anlegen", { name: "Packliste", eintraege: ["Zelt", "Lampe"] });
    expect(l.eintraege).toBe(2);
    const detail = await run("listen_auflisten", { listeId: l.id });
    await run("listeneintrag_abhaken", { id: detail.eintraege[0].id });
    const after = await run("listen_auflisten", { listeId: l.id });
    expect(after.eintraege.map((e: { text: string }) => e.text)).toEqual(["Lampe", "Zelt"]);
    expect(await run("listen_auflisten", {})).toEqual([
      { id: l.id, name: "Packliste", offen: 1, erledigt: 1 },
    ]);
  });

  it("doppelter Name: Fehler statt zweiter Liste", async () => {
    const { run, services } = await setup();
    await run("liste_anlegen", { name: "Filme" });
    expect((await run("liste_anlegen", { name: "filme" })).fehler).toMatch(/schon/);
    expect(services.lists.all()).toHaveLength(1);
  });

  it("Löschen nimmt die Einträge mit; Rückgängig stellt alles wieder her", async () => {
    const { run, services, lastLog } = await setup();
    const l = await run("liste_anlegen", { name: "Geschenkideen", eintraege: ["Buch", "Tee"] });
    await run("liste_loeschen", { id: l.id });
    expect(services.lists.all()).toHaveLength(0);
    services.activity.undo(lastLog());
    expect(services.lists.items(l.id).map((i) => i.text)).toEqual(["Buch", "Tee"]);
  });

  it("Löschen braucht eine Freigabe, Einträge nicht", () => {
    expect(decideApproval("liste_loeschen", TOOL_CATEGORIES, DEFAULTS.approvals)).toMatchObject({
      type: "user-approval",
    });
    expect(decideApproval("listeneintrag_anlegen", TOOL_CATEGORIES, DEFAULTS.approvals)).toBe(
      "not-applicable",
    );
  });
});

describe("Notizen", () => {
  it("anlegen, ändern, suchen, löschen und rückgängig", async () => {
    const { run, services, lastLog } = await setup();
    const n = await run("notiz_anlegen", { titel: "Ideen Garten", text: "Hochbeet" });
    await run("notiz_aendern", { id: n.id, text: "Hochbeet, Kräuterspirale" });
    const hits = await run("notizen_auflisten", { suche: "kräuter" });
    expect(hits).toEqual([{ id: n.id, titel: "Ideen Garten", anfang: "Hochbeet, Kräuterspirale" }]);
    await run("notiz_loeschen", { id: n.id });
    expect(services.notes.all()).toHaveLength(0);
    services.activity.undo(lastLog());
    expect(services.notes.get(n.id).body).toBe("Hochbeet, Kräuterspirale");
  });
});
