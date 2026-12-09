import { describe, expect, it } from "vitest";
import { MAIL_TOOLS } from "../chat/approval.js";
import { testApp } from "../test-helpers.js";
import { parseNews } from "./news.js";

// Nur erfundene Meldungen, nie die echte tagesschau

const story = (id: string, o: Record<string, unknown> = {}) => ({
  sophoraId: id,
  title: `Erfundene Meldung ${id}`,
  firstSentence: `Anriss ${id}`,
  topline: "Erfunden",
  date: new Date().toISOString(),
  shareURL: `https://www.tagesschau.de/inland/${id}.html`,
  ressort: "inland",
  type: "story",
  teaserImage: { imageVariants: { "16x9-256": `https://images.example/${id}.jpg` } },
  ...o,
});

function fakeTagesschau(pages: Record<string, unknown[]>) {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith(".jpg"))
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    const key = Object.keys(pages).find((k) => url.includes(k));
    if (!key) return new Response("nein", { status: 500 });
    return Response.json({ news: pages[key] });
  }) as typeof fetch;
  return { fetcher, calls };
}

describe("tagesschau lesen", () => {
  it("lässt Sport, Videos, kaputte und link-lose Einträge weg", () => {
    const items = parseNews({
      news: [
        story("ok"),
        story("sport", { ressort: "sport" }),
        story("video", { type: "video" }),
        story("ohnelink", { shareURL: null }),
        story("http", { shareURL: "http://x.example/a" }),
        story("kaputtesDatum", { date: "gestern" }),
        { title: "ohne ID" },
        "Müll",
      ],
    });
    expect(items.map((i) => i.sophoraId)).toEqual(["ok"]);
    expect(parseNews(null)).toEqual([]);
    expect(parseNews({ news: "x" })).toEqual([]);
  });
});

describe("Nachrichten", () => {
  it("holt wenig Abrufe, sortiert nach Rubrik und merkt Meldungen", async () => {
    const ts = fakeTagesschau({
      "homepage/": [story("a"), story("b", { ressort: "ausland" })],
      "ressort=inland": [story("a"), story("c")],
      "ressort=ausland": [story("b", { ressort: "ausland" })],
      "ressort=wirtschaft": [],
      "ressort=wissen": [],
    });
    const t = await testApp({ newsFetch: ts.fetcher });
    const r = await t.app.request("/api/nachrichten/aktualisieren", { method: "POST" });
    expect(r.status).toBe(200);
    // Startseite + 4 Ressorts (kein Bundesland gewählt); Bilder kommen mit dazu, hier nicht gespeichert
    expect(ts.calls.filter((u) => u.includes("/api2u/"))).toHaveLength(5);

    const wichtig = (await (await t.app.request("/api/nachrichten")).json()).items;
    expect(wichtig.map((i: { id: string }) => i.id)).toEqual(["a", "b"]);
    const inland = (await (await t.app.request("/api/nachrichten?rubrik=inland")).json()).items;
    expect(inland.map((i: { id: string }) => i.id).sort()).toEqual(["a", "c"]);
    expect((await t.app.request("/api/nachrichten?rubrik=quatsch")).status).toBe(400);

    await t.app.request("/api/nachrichten/c/merken", { method: "PUT" });
    const gemerkt = (await (await t.app.request("/api/nachrichten?rubrik=gemerkt")).json()).items;
    expect(gemerkt).toHaveLength(1);
    expect(gemerkt[0]).toMatchObject({ id: "c", saved: true });
    await t.app.request("/api/nachrichten/c/merken", { method: "DELETE" });
    expect(
      (await (await t.app.request("/api/nachrichten?rubrik=gemerkt")).json()).items,
    ).toHaveLength(0);
    expect(
      (await t.app.request("/api/nachrichten/unbekannt/merken", { method: "PUT" })).status,
    ).toBe(404);
  });

  it("Regional braucht ein gewähltes Bundesland (ohne Komma am Ende)", async () => {
    const ts = fakeTagesschau({
      "homepage/": [],
      "ressort=": [],
      "regions=9": [story("r1", { ressort: "regional" })],
    });
    const t = await testApp({ newsFetch: ts.fetcher });
    await t.app.request("/api/nachrichten/aktualisieren", { method: "POST" });
    expect(ts.calls.some((u) => u.includes("regions"))).toBe(false);
    await t.app.request("/api/nachrichten/einstellungen", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topics: ["inland", "regional"],
        region: 9,
        homeCount: 3,
      }),
    });
    await t.services.news.refresh({ force: true, now: Date.now() + 3_600_000 });
    expect(ts.calls.some((u) => u.endsWith("regions=9"))).toBe(true);
    const reg = (await (await t.app.request("/api/nachrichten?rubrik=regional")).json()).items;
    expect(reg.map((i: { id: string }) => i.id)).toEqual(["r1"]);
  });

  it("nach einem Fehler wächst die Pause, ein Ausfall bricht nichts", async () => {
    let fail = true;
    const calls: number[] = [];
    const fetcher = (async () => {
      calls.push(1);
      if (fail) return new Response("kaputt", { status: 503 });
      return Response.json({ news: [story("x")] });
    }) as typeof fetch;
    const t = await testApp({ newsFetch: fetcher });
    const n = t.services.news;
    const t0 = Date.now();
    await expect(n.refresh({ now: t0 })).rejects.toThrow(/503/);
    const first = calls.length;
    // zu früh: kein neuer Abruf
    expect(await n.refresh({ now: t0 + 60_000 })).toBe(0);
    expect(calls.length).toBe(first);
    fail = false;
    expect(await n.refresh({ now: t0 + 3 * 3600_000 })).toBeGreaterThan(0);
    expect(n.status().lastError).toBeNull();
  });

  it("Bilder liegen lokal, Titel werden gesäubert, Frieda behandelt Meldungen als Fremdtext", async () => {
    const ts = fakeTagesschau({
      "homepage/": [story("a", { title: "<b>Titel</b>\u0007 mit Tag", teaserImage: null })],
      "ressort=": [],
    });
    const t = await testApp({ newsFetch: ts.fetcher });
    await t.services.news.refresh({ force: true });
    const [it] = t.services.news.list("wichtig");
    expect(it?.title).toBe("Titel mit Tag");
    expect(MAIL_TOOLS.has("nachrichten_lesen")).toBe(true);
    expect((await t.app.request("/api/nachrichten/bild/a")).status).toBe(404);
  });
});
