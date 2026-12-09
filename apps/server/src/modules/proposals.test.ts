import { describe, expect, it } from "vitest";
import { AppError } from "../lib/errors.js";
import { testApp } from "../test-helpers.js";
import { acceptProposal } from "./proposal-actions.js";
import { ProposalService } from "./proposals.js";

// Ein erfundenes Rezept als Vorschlag (wie aus rezept_vorschlagen)
const recipe = {
  recipe: { name: "Erfundene Pasta", ingredients: "200 g Nudeln" },
  title: "Erfundene Pasta",
};
const names = (services: { cookbook: { recipes(): { name: string }[] } }) =>
  services.cookbook.recipes().map((r) => r.name);

describe("Vorschläge", () => {
  it("accept führt aus und ist idempotent", async () => {
    const { services } = await testApp();
    const p = services.proposals.create("recipe", null, recipe);
    const a = acceptProposal(services, p.id);
    expect(a.repeated).toBe(false);
    expect(names(services)).toEqual(["Erfundene Pasta"]);
    const b = acceptProposal(services, p.id);
    expect(b.repeated).toBe(true);
    expect(b.result).toEqual(a.result);
    expect(names(services)).toHaveLength(1);
    expect(services.activity.list()[0]?.approval).toBe("bestaetigt");
  });

  it("decline: danach lässt sich der Vorschlag nicht mehr annehmen", async () => {
    const { services } = await testApp();
    const p = services.proposals.create("recipe", null, recipe);
    expect(services.proposals.decline(p.id).status).toBe("declined");
    expect(() => acceptProposal(services, p.id)).toThrow(AppError);
    expect(names(services)).toEqual([]);
  });

  it("nach 7 Tagen: 410", async () => {
    const { db, services } = await testApp();
    let now = new Date("2026-11-12T10:00:00Z");
    const svc = new ProposalService(db, () => now);
    const p = svc.create("recipe", null, recipe);
    now = new Date("2026-11-20T10:00:00Z");
    expect(svc.get(p.id).expired).toBe(true);
    let status = 0;
    try {
      acceptProposal({ ...services, proposals: svc }, p.id);
    } catch (e) {
      status = (e as AppError).status;
    }
    expect(status).toBe(410);
  });

  it("unbekannte ID: 404", async () => {
    const { app } = await testApp();
    expect((await app.request("/api/proposals/gibt-es-nicht")).status).toBe(404);
    expect(
      (await app.request("/api/proposals/gibt-es-nicht/accept", { method: "POST" })).status,
    ).toBe(404);
  });

  it("Routen: annehmen legt das Rezept an, Antwort mit logId; Rückgängig geht", async () => {
    const { app, services } = await testApp();
    const p = services.proposals.create("recipe", null, recipe);
    const res = await app.request(`/api/proposals/${p.id}/accept`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      result: { recipeId: string; logId: string };
    };
    expect(body.status).toBe("accepted");
    expect(body.result.recipeId).toBeTruthy();
    const undo = await app.request(`/api/aktivitaet/${body.result.logId}/rueckgaengig`, {
      method: "POST",
    });
    expect(undo.status).toBe(204);
    expect(names(services)).toEqual([]);
  });
});
