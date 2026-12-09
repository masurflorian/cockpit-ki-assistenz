import { HealthSchema } from "@cockpit/shared";
import { describe, expect, it } from "vitest";
import { setSetting } from "./settings.js";
import { testApp } from "./test-helpers.js";

describe("Health", () => {
  it("antwortet mit dem Assistentennamen aus den Einstellungen", async () => {
    const { app, db } = await testApp();
    expect(HealthSchema.parse(await (await app.request("/api/health")).json()).name).toBe("Frieda");
    setSetting(db, "assistant", {
      name: "Berta",
      tone: "",
      voice: { sendDirect: false, markUncertain: true },
    });
    expect(HealthSchema.parse(await (await app.request("/api/health")).json()).name).toBe("Berta");
  });
});
