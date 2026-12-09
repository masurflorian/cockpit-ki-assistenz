import type { KnowledgeNote } from "@cockpit/shared";
import { describe, expect, it } from "vitest";
import { testApp } from "../test-helpers.js";
import { buildGraph, factsOf } from "./graph.js";

const note = (title: string, topic: string, bodyMd: string): KnowledgeNote => ({
  id: title,
  slug: title.toLowerCase(),
  title,
  topic,
  bodyMd,
  createdAt: "2026-11-10T08:00:00.000Z",
  updatedAt: "2026-11-10T08:00:00.000Z",
  trashedAt: null,
});

describe("Wissen-Graph", () => {
  it("verknüpft Notizen, wenn ein Titel als Wort im Text einer anderen vorkommt", () => {
    const g = buildGraph([
      note("Auto", "Fahrzeuge", "Golf, Werkstatt ist Autohaus Beispiel."),
      note("Werkstatt", "Fahrzeuge", "Autohaus Beispiel in Musterstadt."),
      note("Mama", "Personen", "Mamas Geburtstag im Mai."), // „Mama“ ist nur Teil von „Mamas“
      note("Wohnung", "Wohnen", "Miete 700 €."),
    ]);
    expect(g.edges).toEqual([{ from: "auto", to: "werkstatt" }]);
    expect(g.topics).toEqual([
      { name: "Fahrzeuge", count: 2 },
      { name: "Personen", count: 1 },
      { name: "Wohnen", count: 1 },
    ]);
  });

  it("zu kurze Titel verknüpfen nie, Groß-/Kleinschreibung ist egal", () => {
    const g = buildGraph([
      note("A1", "x", "a1"),
      note("Hund", "y", "Der HUND heißt Rex."),
      note("Tierarzt", "y", "für den hund"),
    ]);
    expect(g.edges).toEqual([{ from: "hund", to: "tierarzt" }]);
  });

  it("zerlegt Notizen in kurze Aussagen", () => {
    expect(factsOf("- Golf\n- TÜV im Mai\n* Winterreifen drauf")).toEqual([
      "Golf",
      "TÜV im Mai",
      "Winterreifen drauf",
    ]);
    expect(factsOf("Das ist eins. Das ist zwei! Und drei?")).toEqual([
      "Das ist eins.",
      "Das ist zwei!",
      "Und drei?",
    ]);
  });

  it("GET /api/wissen/graph liefert den Graphen", async () => {
    const { app, services } = await testApp();
    services.knowledge.remember({
      title: "Auto",
      topic: "Fahrzeuge",
      content: "Werkstatt ist Müller",
      mode: "ergaenzen",
    });
    services.knowledge.remember({
      title: "Werkstatt",
      topic: "Fahrzeuge",
      content: "Müller, Musterstadt",
      mode: "ergaenzen",
    });
    const g = await (await app.request("/api/wissen/graph")).json();
    expect(g.notes).toHaveLength(2);
    expect(g.edges).toHaveLength(1);
  });
});
