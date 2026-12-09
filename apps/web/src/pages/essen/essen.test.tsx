import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChatActionsContext } from "../../context";
import { mockApi } from "../../test/api-mock";
import { addDays, isoWeek, longDay, range } from "./dates";
import { Einkauf } from "./Einkauf";
import { ingredientLines, scaleQty, stepLines } from "./recipeText";
import { Woche } from "./Woche";

// Nur erfundene Rezepte und Artikel
describe("Rezepttext", () => {
  it("trennt Menge und Zutat, Überschriften bleiben Überschriften", () => {
    expect(ingredientLines("Für den Teig:\n200 g Mehl\n1 Prise Salz\nPfeffer\n2–3 EL Öl")).toEqual([
      { kind: "head", text: "Für den Teig" },
      { kind: "item", name: "Mehl", qty: "200 g" },
      { kind: "item", name: "Salz", qty: "1 Prise" },
      { kind: "item", name: "Pfeffer", qty: "" },
      { kind: "item", name: "Öl", qty: "2–3 EL" },
    ]);
  });

  it("rechnet nur eindeutige Mengen um", () => {
    expect(scaleQty("200 g", 1.5)).toBe("300 g");
    expect(scaleQty("1 Dose", 1.5)).toBe("1,5 Dose");
    expect(scaleQty("2–3 EL", 2)).toBe("2–3 EL");
    expect(scaleQty("½ Bund", 2)).toBe("½ Bund");
  });

  it("nummeriert Schritte über Abschnitte hinweg", () => {
    expect(stepLines("## Teig\nRühren.\n## Backen\nIn den Ofen.")).toEqual([
      { kind: "head", text: "Teig" },
      { kind: "step", n: 1, text: "Rühren." },
      { kind: "head", text: "Backen" },
      { kind: "step", n: 2, text: "In den Ofen." },
    ]);
  });
});

describe("Datumshilfen", () => {
  it("Woche, Bereich und langer Tag", () => {
    expect(isoWeek("2026-11-18")).toBe(47);
    expect(range("2026-11-16", "2026-11-22")).toBe("16. bis 22. November");
    expect(range("2026-11-30", "2026-12-06")).toBe("30. November bis 6. Dezember");
    expect(longDay("2026-11-18")).toBe("Mittwoch, 18. November");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("Reiter Einkauf", () => {
  const item = (o: Record<string, unknown>) => ({
    section: "Sonstiges",
    quantity: null,
    checkedAt: null,
    createdAt: "2026-11-18T10:00:00.000Z",
    ...o,
  });

  it("offene Artikel, Erledigt-Kasten nur für die letzte Stunde, Oft gekauft ohne Doppeltes", async () => {
    const now = Date.now();
    mockApi({
      "GET /api/einkauf": {
        items: [
          item({ id: "1", name: "Hafermilch", quantity: "1 l" }),
          item({ id: "2", name: "Äpfel", checkedAt: new Date(now - 10 * 60_000).toISOString() }),
          item({ id: "3", name: "Brot", checkedAt: new Date(now - 2 * 3_600_000).toISOString() }),
        ],
        frequent: [{ name: "Hafermilch" }, { name: "Bananen" }],
      },
    });
    render(<Einkauf />);
    expect(await screen.findByText("Hafermilch")).toBeInTheDocument();
    expect(screen.getByText("1 l")).toBeInTheDocument();
    const box = screen.getByText(/Erledigt · 1/).closest(".donebox") as HTMLElement;
    expect(within(box).getByText("Äpfel")).toBeInTheDocument();
    expect(within(box).getByText("noch 50 min")).toBeInTheDocument();
    expect(screen.queryByText("Brot")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Oft gekauft/ }));
    expect(screen.getByRole("button", { name: "Bananen" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hafermilch" })).not.toBeInTheDocument();
  });

  it("Eingabe legt an, mit großem Anfangsbuchstaben", async () => {
    const api = mockApi({
      "GET /api/einkauf": { items: [], frequent: [] },
      "POST /api/einkauf": [],
    });
    render(<Einkauf />);
    expect(await screen.findByText("Alles da. Die Liste ist leer.")).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText("Was fehlt?"), "tomaten{Enter}");
    expect(api.sent("POST", "/api/einkauf")[0]?.body).toEqual({ items: [{ name: "Tomaten" }] });
  });
});

describe("Woche", () => {
  it("Essen planen fragt die Assistentin nach der Woche", async () => {
    mockApi({
      "GET /api/wochenplan": {
        von: "2026-11-16",
        bis: "2026-11-22",
        heute: "2026-11-19",
        meals: [],
      },
      "GET /api/rezepte": [],
    });
    const ask = vi.fn();
    render(
      <ChatActionsContext.Provider value={{ ask, open: vi.fn(), pickDocument: vi.fn() }}>
        <Woche />
      </ChatActionsContext.Provider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Essen planen" }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("KW 47"));
    expect(screen.getByRole("button", { name: "Zum Einkauf hinzufügen" })).toBeInTheDocument();
  });
});

describe("Woche: mehrere Gerichte", () => {
  it("Mehrfachauswahl legt neue an, entfernt abgewählte, freie Gerichte bleiben wählbar", async () => {
    const meal = (o: Record<string, unknown>) => ({
      servings: 3,
      cooked: false,
      recipeId: null,
      createdAt: "",
      updatedAt: "",
      ...o,
    });
    const api = mockApi({
      "GET /api/wochenplan": {
        von: "2026-11-16",
        bis: "2026-11-22",
        heute: "2026-11-19",
        meals: [
          meal({ id: "m1", date: "2026-11-20", dish: "Erfundenes Curry", recipeId: "r1" }),
          meal({ id: "m2", date: "2026-11-20", dish: "Erfundenes Naanbrot" }),
        ],
      },
      "GET /api/rezepte": [
        { id: "r1", name: "Erfundenes Curry", totalMinutes: 30 },
        { id: "r2", name: "Erfundener Kuchen", totalMinutes: null },
      ],
      "POST /api/wochenplan": meal({ id: "m3" }),
      "DELETE /api/wochenplan/m2": null,
    });
    render(<Woche />);
    expect(await screen.findByText("Erfundenes Naanbrot")).toBeInTheDocument();
    expect(screen.getAllByText("Erfundenes Curry")).toHaveLength(1);
    await userEvent.click(
      screen.getByRole("button", { name: "Freitag, 20. November: Gerichte wählen" }),
    );
    await userEvent.click(await screen.findByRole("button", { name: /Erfundener Kuchen/ }));
    await userEvent.click(screen.getByRole("button", { name: /Erfundenes Naanbrot.*ohne Rezept/ }));
    await userEvent.click(screen.getByRole("button", { name: "Übernehmen (2)" }));
    await vi.waitFor(() => expect(api.sent("POST", "/api/wochenplan")).toHaveLength(1));
    expect(api.sent("POST", "/api/wochenplan")[0]?.body).toMatchObject({
      date: "2026-11-20",
      recipeId: "r2",
    });
    expect(api.sent("DELETE", "/api/wochenplan/m2")).toHaveLength(1);
    expect(api.sent("DELETE", "/api/wochenplan/m1")).toHaveLength(0);
  });
});
