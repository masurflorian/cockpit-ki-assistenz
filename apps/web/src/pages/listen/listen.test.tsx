import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { mockApi } from "../../test/api-mock";
import { Listen } from "./Listen";
import { dueLabel, dueWarn, repeatLabel } from "./todoText";

// Nur erfundene Todos, Listen und Notizen

const at = (path: string) => (
  <Router hook={memoryLocation({ path }).hook}>
    <Listen />
  </Router>
);
describe("Todo-Texte", () => {
  const today = "2026-11-18"; // Mittwoch
  it("Fälligkeit kurz", () => {
    expect(dueLabel(null, today)).toBe("");
    expect(dueLabel("2026-11-15", today)).toBe("seit 15.11.");
    expect(dueLabel(today, today)).toBe("Heute");
    expect(dueLabel("2026-11-19", today)).toBe("Morgen");
    expect(dueLabel("2026-11-20", today)).toBe("Fr");
    expect(dueLabel("2026-11-30", today)).toBe("30.11.");
    expect(dueLabel("2027-01-05", today)).toBe("5.1.2027");
  });

  it("Frist-Farbe: überfällig, heute, Vertragsfrist in 14 Tagen", () => {
    const t = (dueDate: string | null, source = "manuell", doneAt: string | null = null) => ({
      dueDate,
      source,
      doneAt,
    });
    expect(dueWarn(t("2026-11-17"), today)).toBe(true);
    expect(dueWarn(t(today), today)).toBe(true);
    expect(dueWarn(t("2026-11-25"), today)).toBe(false);
    expect(dueWarn(t("2026-11-25", "vertrag"), today)).toBe(true);
    expect(dueWarn(t(today, "manuell", "2026-11-18T08:00:00Z"), today)).toBe(false);
  });

  it("Wiederholung in Worten", () => {
    expect(repeatLabel({ freq: "daily", interval: 3 }, null)).toBe("alle 3 Tage");
    expect(repeatLabel({ freq: "weekly", interval: 1 }, "2026-11-18")).toBe("jeden Mittwoch");
    expect(repeatLabel({ freq: "weekly", interval: 2 }, "2026-11-18")).toBe("alle 2 Wochen");
    expect(repeatLabel({ freq: "yearly", interval: 1 }, null)).toBe("jedes Jahr");
  });
});

describe("Thema Listen", () => {
  const todo = (o: Record<string, unknown>) => ({
    notes: null,
    dueDate: null,
    priority: 0,
    recurrence: null,
    doneAt: null,
    source: "manuell",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    ...o,
  });

  it("Todos (heute Erledigtes durchgestrichen), Listen mit Zähler, Notizen mit erster Zeile", async () => {
    mockApi({
      "GET /api/todos": ({ url }: { url: URL }) =>
        url.searchParams.get("erledigt")
          ? [
              todo({ id: "d1", title: "Erfundenes Heute", doneAt: new Date().toISOString() }),
              todo({ id: "d2", title: "Erfundenes Gestern", doneAt: "2020-01-01T10:00:00Z" }),
            ]
          : [
              todo({
                id: "t1",
                title: "Erfundenes Gießen",
                recurrence: { freq: "daily", interval: 3 },
              }),
            ],
      "GET /api/listen": [
        {
          id: "l1",
          name: "Packliste Test",
          position: 0,
          open: 3,
          done: 1,
          createdAt: "",
          updatedAt: "",
        },
      ],
      "GET /api/notizen": [
        {
          id: "n1",
          title: "Testnotiz",
          body: "\nErste Zeile\nZweite",
          createdAt: "",
          updatedAt: "",
        },
      ],
    });
    const view = render(at("/listen"));
    expect(await screen.findByText("Erfundenes Gießen")).toBeInTheDocument();
    expect(screen.getByText("alle 3 Tage")).toBeInTheDocument();
    expect(await screen.findByText("Erfundenes Heute")).toHaveClass("done");
    expect(screen.queryByText("Erfundenes Gestern")).not.toBeInTheDocument();
    expect(screen.queryByText("Packliste Test")).not.toBeInTheDocument();
    view.unmount();

    const lists = render(at("/listen/eigene"));
    expect(await screen.findByText("Packliste Test")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.queryByText("Erfundenes Gießen")).not.toBeInTheDocument();
    lists.unmount();

    render(at("/listen/notizen"));
    expect(await screen.findByText("Erste Zeile")).toBeInTheDocument();
  });

  it("Bearbeiten-Sheet speichert Fälligkeit und Wiederholung", async () => {
    const api = mockApi({
      "GET /api/todos": ({ url }: { url: URL }) =>
        url.searchParams.get("erledigt") ? [] : [todo({ id: "t1", title: "Erfundenes Rad" })],
      "GET /api/listen": [],
      "GET /api/notizen": [],
      "PATCH /api/todos/t1": todo({ id: "t1", title: "Erfundenes Rad" }),
    });
    render(at("/listen"));
    await userEvent.click(await screen.findByRole("button", { name: "Erfundenes Rad bearbeiten" }));
    await userEvent.click(screen.getByRole("button", { name: "Heute" }));
    await userEvent.click(screen.getByRole("button", { name: "Woche" }));
    await userEvent.click(screen.getByRole("button", { name: "Größerer Abstand" }));
    expect(screen.getByText("alle 2 Wochen")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    const body = api.sent("PATCH", "/api/todos/t1")[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      title: "Erfundenes Rad",
      dueDate: new Date().toLocaleDateString("sv-SE"),
      recurrence: { freq: "weekly", interval: 2 },
      notes: null,
    });
  });
});
