import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi } from "../test/api-mock";
import { ShoppingPickCard, type ShoppingPickData } from "./ShoppingPickCard";

const data: ShoppingPickData = {
  proposalId: "sp1",
  recipeName: "Erfundener Linseneintopf",
  portionen: 6,
  grundPortionen: 4,
  factor: 1.5,
  items: [
    {
      name: "rote Linsen",
      quantity: "375 g",
      original: "250 g rote Linsen",
      selected: true,
      onList: null,
    },
    { name: "Zwiebel", quantity: "3", original: "2 Zwiebel", selected: true, onList: "2" },
    { name: "Salz", quantity: null, original: "Salz", selected: false, onList: null },
  ],
  hinweise: ["Auf 6 Portionen umgerechnet."],
};
const open = {
  id: "sp1",
  kind: "shopping",
  status: "open",
  payload: {},
  result: null,
  expired: false,
};

describe("Karte: Einkauf aus Rezept", () => {
  it("schickt nur die abgehakten Nummern", async () => {
    const api = mockApi({
      "GET /api/proposals/sp1": open,
      "POST /api/proposals/sp1/accept": { status: "accepted", result: {}, repeated: false },
    });
    render(<ShoppingPickCard data={data} />);
    expect(screen.getByRole("region")).toHaveTextContent("steht schon auf der Liste: 2");
    await userEvent.click(screen.getByRole("checkbox", { name: /Zwiebel/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Salz/ }));
    await userEvent.click(await screen.findByRole("button", { name: "AUF DIE LISTE (2)" }));
    await waitFor(() => expect(api.sent("POST", "/api/proposals/sp1/accept")).toHaveLength(1));
    expect(api.sent("POST", "/api/proposals/sp1/accept")[0]?.body).toEqual({ selected: [0, 2] });
  });

  it("NICHT lehnt ab", async () => {
    const api = mockApi({
      "GET /api/proposals/sp1": open,
      "POST /api/proposals/sp1/decline": { status: "declined" },
    });
    render(<ShoppingPickCard data={data} />);
    await userEvent.click(await screen.findByRole("button", { name: "NICHT" }));
    await waitFor(() => expect(api.sent("POST", "/api/proposals/sp1/decline")).toHaveLength(1));
  });
});
