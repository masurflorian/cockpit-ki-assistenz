import { describe, expect, it } from "vitest";
import { googleAuth } from "../db/schema.js";
import { testApp } from "../test-helpers.js";
import { FakeGoogle } from "./fake.js";

const post = (path: string) => ({ method: "POST", path });

async function connect(app: Awaited<ReturnType<typeof testApp>>["app"], code = "gueltiger-code") {
  const { url } = await (await app.request("/api/google/connect", { method: "POST" })).json();
  const state = new URL(url).searchParams.get("state") ?? "";
  return { url, res: await app.request(`/api/google/callback?code=${code}&state=${state}`) };
}

describe("Google-Verbindung", () => {
  it("ohne Zugangsdaten verständliche Meldung statt Absturz", async () => {
    const { app } = await testApp({ googleConfigured: false });
    expect((await (await app.request("/api/google/status")).json()).configured).toBe(false);
    const res = await app.request("/api/google/connect", { method: "POST" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("GOOGLE_CLIENT_ID");
  });

  it("Anmeldung: richtige Berechtigungen, Tokens verschlüsselt gespeichert", async () => {
    const google = new FakeGoogle();
    const { app, db } = await testApp({ google });
    const { url, res } = await connect(app);
    const u = new URL(url);
    expect(u.searchParams.get("scope")).toContain("calendar.app.created");
    expect(u.searchParams.get("scope")).toContain("calendar.readonly");
    expect(u.searchParams.get("scope")).not.toContain("auth/calendar ");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/ich/google?google=verbunden");

    const status = await (await app.request("/api/google/status")).json();
    expect(status).toMatchObject({ configured: true, connected: true, email: "test@example.com" });
    const row = db.select().from(googleAuth).get();
    expect(row?.refreshTokenEnc).not.toContain("refresh-1");
    expect(JSON.stringify(row)).not.toContain("access-1");
  });

  it("lehnt falschen State und falschen Code ab", async () => {
    const google = new FakeGoogle();
    const { app } = await testApp({ google });
    const bad = await app.request("/api/google/callback?code=gueltiger-code&state=erfunden");
    expect(bad.headers.get("location")).toBe("/ich/google?google=fehler");
    const { res } = await connect(app, "falscher-code");
    expect(res.headers.get("location")).toBe("/ich/google?google=fehler");
    expect((await (await app.request("/api/google/status")).json()).connected).toBe(false);
    // State ist nur einmal verwendbar
    const { url } = await (await app.request("/api/google/connect", { method: "POST" })).json();
    const state = new URL(url).searchParams.get("state");
    await app.request(`/api/google/callback?code=gueltiger-code&state=${state}`);
    const again = await app.request(`/api/google/callback?code=gueltiger-code&state=${state}`);
    expect(again.headers.get("location")).toBe("/ich/google?google=fehler");
  });

  it("erneuert abgelaufene Tokens selbst und merkt, wenn der Zugang widerrufen wurde", async () => {
    const google = new FakeGoogle();
    const { app, services } = await testApp({ google });
    await connect(app);
    const info = () =>
      services.google.api<{ email: string }>("https://openidconnect.googleapis.com/v1/userinfo");
    expect((await info()).email).toBe("test@example.com");

    google.validAccess.clear(); // Zugriffstoken „abgelaufen“
    expect((await info()).email).toBe("test@example.com");
    expect(google.accessCounter).toBeGreaterThan(1);

    google.validAccess.clear();
    google.refreshTokens.clear(); // Nutzer hat den Zugang bei Google entfernt
    await expect(info()).rejects.toThrow(/neu verbinden/);
    expect((await (await app.request("/api/google/status")).json()).connected).toBe(false);
  });

  it("Trennen widerruft bei Google und löscht lokal", async () => {
    const google = new FakeGoogle();
    const { app, db } = await testApp({ google });
    await connect(app);
    expect(
      (
        await app.request(
          "/api/google/disconnect",
          post("").method === "POST" ? { method: "POST" } : {},
        )
      ).status,
    ).toBe(204);
    expect(google.revoked).toEqual(["refresh-1"]);
    expect(db.select().from(googleAuth).all()).toHaveLength(0);
  });
});
