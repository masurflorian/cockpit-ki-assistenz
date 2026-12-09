import type { Contract, Document } from "@cockpit/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { mockApi } from "../../test/api-mock";
import { contractName, costLabel, deadlineState, termLabel } from "./contractText";
import { Dokument } from "./Dokument";
import { Dokumente } from "./Dokumente";
import { inFolder, nameParts, sortDocs } from "./docFiles";
import { NewDocSheet } from "./NewDocSheet";
import { Vertraege } from "./Vertraege";

// Nur erfundene Dokumente und Verträge
const doc = (o: Partial<Document>): Document => ({
  id: "d",
  name: "2026-03-14 Rechnung Erfundene Stadtwerke",
  category: "beleg",
  area: "wohnen",
  taxRelevant: false,
  private: false,
  pageCount: 1,
  sizeBytes: 300_000,
  readStatus: "gelesen",
  readError: null,
  suggestion: null,
  createdAt: "2026-03-15T10:00:00Z",
  ...o,
});

const contract = (o: Partial<Contract>): Contract => ({
  id: "c",
  provider: "Erfundenes Fitnessstudio",
  title: null,
  contractNumber: "X-1",
  costCents: 2990,
  costInterval: "monat",
  startDate: "2025-12-01",
  termMonths: 12,
  noticeValue: 1,
  noticeUnit: "monate",
  renewMonths: 12,
  cancelByFixed: null,
  notes: null,
  documentId: null,
  status: "laeuft",
  endsOn: "2026-11-30",
  cancelBy: "2026-10-31",
  cancelByComputed: true,
  monthlyCents: 2990,
  todoId: null,
  eventId: null,
  missedCancelBy: null,
  createdAt: "2025-12-01T10:00:00Z",
  ...o,
});

const at = (path: string, route: string, node: React.ReactNode) =>
  render(
    <Router hook={memoryLocation({ path }).hook}>
      <Route path={route}>{node}</Route>
    </Router>,
  );

describe("Ablage-Hilfen", () => {
  it("liest Datum, Art, Absender und Person aus dem Namen", () => {
    expect(nameParts("2026-03-14 Rechnung Erfundene Stadtwerke – Erika Test")).toEqual({
      date: "2026-03-14",
      year: "2026",
      art: "Rechnung",
      sender: "Erfundene Stadtwerke",
      person: "Erika Test",
    });
    expect(nameParts("Scan vom Dienstag")).toBeNull();
  });

  it("Sammelordner sammeln quer, Bereiche nach Feld", () => {
    const rechnung = doc({});
    const bescheid = doc({
      name: "2026-05-01 Steuerbescheid Finanzamt Erfunden",
      area: "finanzen",
    });
    expect(inFolder("rechnungen", rechnung)).toBe(true);
    expect(inFolder("steuer", bescheid)).toBe(true);
    expect(inFolder("steuer", doc({ taxRelevant: true }))).toBe(true);
    expect(inFolder("wohnen", rechnung)).toBe(true);
    expect(inFolder("finanzen", rechnung)).toBe(false);
  });

  it("sortiert nach Datum im Namen oder nach Name ohne Datum", () => {
    const a = doc({ id: "a", name: "2026-01-02 Rechnung Zebra" });
    const b = doc({ id: "b", name: "2026-06-01 Rechnung Anton" });
    expect(sortDocs([a, b], "datum").map((d) => d.id)).toEqual(["b", "a"]);
    expect(sortDocs([a, b], "name").map((d) => d.id)).toEqual(["b", "a"]);
    expect(sortDocs([b, a], "name").map((d) => d.id)).toEqual(["b", "a"]);
  });
});

describe("Vertrags-Texte", () => {
  it("Kosten, Laufzeit, Frist", () => {
    const c = contract({});
    expect(contractName(c)).toBe("Erfundenes Fitnessstudio");
    // Zahlformat setzt ein geschütztes Leerzeichen vor „€“
    const plain = (s: string | null) => s?.replace(/\u00a0/g, " ");
    expect(plain(costLabel(c))).toBe("29,90 € im Monat");
    expect(
      plain(costLabel(contract({ costCents: 12000, costInterval: "jahr", monthlyCents: 1000 }))),
    ).toBe("120 € im Jahr (10 € im Monat)");
    expect(termLabel(c)).toBe("bis 30.11.2026, verlängert sich um 12 Monate");
    expect(deadlineState(c, "2026-10-20")).toEqual({ kind: "bald", days: 11 });
    expect(deadlineState(c, "2026-08-01")).toBeNull();
    expect(deadlineState(contract({ status: "gekuendigt" }), "2026-10-20")).toBeNull();
    const missed = contract({ missedCancelBy: "2026-10-31", cancelBy: "2027-10-31" });
    expect(deadlineState(missed, "2026-11-05")?.kind).toBe("verpasst");
    // Nach 14 Tagen ist es Geschichte: keine Warnung mehr
    expect(deadlineState(missed, "2026-11-20")).toBeNull();
  });
});

describe("Büro › Dokumente", () => {
  it("Ordner zählen, Suche fragt den Server", async () => {
    const api = mockApi({
      "GET /api/dokumente": ({ url }: { url: URL }) =>
        url.searchParams.get("q")
          ? [doc({ id: "x", name: "2026-02-01 Brief Erfundenes Amt" })]
          : [
              doc({}),
              doc({ id: "g", name: "2026-04-01 Befund Erfundene Praxis", area: "gesundheit" }),
            ],
    });
    render(<Dokumente />);
    expect(
      await screen.findByRole("link", { name: "Ordner Rechnungen, 1 Datei, automatisch" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Ordner Gesundheit, 1 Datei, privat" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2 Dateien")).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText("In Dokumenten suchen"), "Amt");
    expect(await screen.findByText("1 Datei gefunden")).toBeInTheDocument();
    expect(screen.getByText("2026-02-01 Brief Erfundenes Amt.pdf")).toBeInTheDocument();
    expect(api.sent("GET", "/api/dokumente").length).toBeGreaterThan(1);
  });
});

describe("Dokument", () => {
  it("Schalter steuerrelevant schickt die Änderung, privater Bereich sperrt das Besprechen", async () => {
    const api = mockApi({
      "GET /api/dokumente/d": doc({ area: "gesundheit" }),
      "PATCH /api/dokumente/d": doc({ area: "gesundheit", taxRelevant: true }),
    });
    at("/dokument/d", "/dokument/:id", <Dokument />);
    await userEvent.click(await screen.findByRole("switch", { name: "Steuerrelevant" }));
    expect(api.sent("PATCH", "/api/dokumente/d")[0]?.body).toEqual({ taxRelevant: true });
    expect(screen.getByRole("switch", { name: "Privat" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: /besprechen/ })).toBeDisabled();
    expect(screen.getByText(/Der Bereich Gesundheit ist privat/)).toBeInTheDocument();
  });

  it("Bereich wählen", async () => {
    const api = mockApi({
      "GET /api/dokumente/d": doc({}),
      "PATCH /api/dokumente/d": doc({ area: "auto" }),
    });
    at("/dokument/d", "/dokument/:id", <Dokument />);
    await userEvent.click(await screen.findByRole("button", { name: "Wohnen ›" }));
    const sheet = screen.getByRole("dialog", { name: "Bereich wählen" });
    expect(within(sheet).queryByText("Rechnungen")).toBeNull();
    await userEvent.click(within(sheet).getByRole("button", { name: /Auto/ }));
    expect(api.sent("PATCH", "/api/dokumente/d")[0]?.body).toEqual({ area: "auto" });
  });
});

describe("Neues Dokument", () => {
  it("legt mit dem Vorschlag ab: Name, Ordner, steuerrelevant", async () => {
    const suggestion = {
      name: "2026-11-02 Rechnung Erfundene Praxis",
      category: "gesundheit" as const,
      area: "gesundheit" as const,
      taxRelevant: true,
    };
    const api = mockApi({
      "GET /api/dokumente/n": doc({ id: "n", name: "Scan", area: "sonstiges", suggestion }),
      "PATCH /api/dokumente/n": doc({ id: "n" }),
    });
    at("/buero/dokumente", "/buero/dokumente", <NewDocSheet id="n" onDone={() => undefined} />);
    expect(await screen.findByText("2026-11-02 Rechnung Erfundene Praxis")).toBeInTheDocument();
    expect(screen.getByText("Gesundheit (privat)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ablegen" }));
    expect(api.sent("PATCH", "/api/dokumente/n")[0]?.body).toEqual({
      name: "2026-11-02 Rechnung Erfundene Praxis",
      category: "gesundheit",
      area: "gesundheit",
      taxRelevant: true,
      dismissSuggestion: true,
    });
  });
});

describe("Büro › Verträge", () => {
  it("Summe im Monat und gekündigte unten", async () => {
    mockApi({
      "GET /api/vertraege": [
        contract({
          id: "a",
          provider: "Erfundenes Streaming",
          status: "gekuendigt",
          monthlyCents: 999,
        }),
        contract({ id: "b" }),
      ],
    });
    render(<Vertraege />);
    expect(await screen.findByText("Zusammen 29,90 € im Monat")).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveTextContent("Erfundenes Fitnessstudio");
    expect(links[1]).toHaveTextContent("gekündigt");
  });
});
