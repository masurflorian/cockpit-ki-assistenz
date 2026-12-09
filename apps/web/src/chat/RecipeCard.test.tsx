import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../test/api-mock";
import { PartBoundary } from "./PartBoundary";
import { RecipeCard, type RecipeCardData } from "./RecipeCard";

const data: RecipeCardData = {
  proposalId: "rz1",
  title: "Erfundener Linseneintopf",
  portionen: 4,
  zeitMin: 55,
  zutatenCount: 6,
  schritteCount: 3,
  vegan: ["Butter"],
  truncated: [],
  ohneMenge: 2,
  sourceHost: "kochen.example",
  duplicate: false,
};

function Broken(): never {
  throw new Error("kaputt");
}

const open = {
  id: "rz1",
  kind: "recipe",
  status: "open",
  payload: {},
  result: null,
  expired: false,
};

describe("Karte: Rezept", () => {
  it("zeigt Vorschau und Hinweise; erst der Klick speichert", async () => {
    const api = mockApi({
      "GET /api/proposals/rz1": open,
      "POST /api/proposals/rz1/accept": { status: "accepted", result: {}, repeated: false },
    });
    render(<RecipeCard data={data} />);
    const card = screen.getByRole("region", {
      name: "Vorschlag: Rezept Erfundener Linseneintopf speichern",
    });
    expect(card).toHaveTextContent(
      "4 Portionen · 55 Min. · 6 Zutaten · 3 Schritte · von kochen.example",
    );
    expect(card).toHaveTextContent("Enthält vermutlich nicht Veganes: Butter.");
    expect(card).toHaveTextContent("2 Zutaten haben keine Menge");
    expect(api.sent("POST", "/api/proposals/rz1/accept")).toHaveLength(0);
    await userEvent.click(await screen.findByRole("button", { name: "INS KOCHBUCH" }));
    await waitFor(() => expect(api.sent("POST", "/api/proposals/rz1/accept")).toHaveLength(1));
  });

  it("warnt bei Namensdoppel und bei gekürzten Feldern, ohne Vegan-Zeile wenn nichts auffällt", async () => {
    mockApi({ "GET /api/proposals/rz1": open });
    render(
      <RecipeCard
        data={{
          ...data,
          vegan: [],
          duplicate: true,
          truncated: ["Schritte"],
          ohneMenge: 0,
          zeitMin: 90,
        }}
      />,
    );
    const card = screen.getByRole("region");
    expect(card).toHaveTextContent("Ein Rezept mit diesem Namen gibt es schon.");
    expect(card).toHaveTextContent("gekürzt (Schritte)");
    expect(card).toHaveTextContent("1 h 30 Min.");
    expect(card).not.toHaveTextContent("Veganes");
  });

  it("NICHT lehnt ab", async () => {
    const api = mockApi({
      "GET /api/proposals/rz1": open,
      "POST /api/proposals/rz1/decline": { status: "declined" },
    });
    render(<RecipeCard data={data} />);
    await userEvent.click(await screen.findByRole("button", { name: "NICHT" }));
    await waitFor(() => expect(api.sent("POST", "/api/proposals/rz1/decline")).toHaveLength(1));
  });

  it("Karte vom Server so, wie er sie seit dem Umbau schickt (ohne Sammlungsname, Listen ohne Inhalt), stürzt nicht ab", async () => {
    mockApi({ "GET /api/proposals/rz1": open });
    const older = { ...data, vegan: undefined, truncated: undefined } as unknown as RecipeCardData;
    render(<RecipeCard data={older} />);
    expect(await screen.findByRole("button", { name: "INS KOCHBUCH" })).toBeInTheDocument();
  });

  it("ein kaputtes Element zeigt nur einen Hinweis statt den Chat zu leeren", () => {
    const err = console.error;
    console.error = () => undefined;
    render(
      <PartBoundary>
        <Broken />
      </PartBoundary>,
    );
    console.error = err;
    expect(screen.getByText("Dieses Element lässt sich nicht mehr anzeigen.")).toBeInTheDocument();
  });
});
