import { describe, expect, it } from "vitest";
import {
  type FetchImpl,
  fetchPage,
  isBlockedIp,
  parseWebUrl,
  robotsAllows,
  WebFetchError,
} from "./web-fetch.js";

const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });

const publicResolver = async () => ["93.184.216.34"];

/** Nachbau des Netzes: Pfad → Antwort. robots.txt fehlt, wenn nicht angegeben. */
const fakeNet =
  (routes: Record<string, () => Response>, seen: string[] = []): FetchImpl =>
  async (url) => {
    seen.push(url);
    const u = new URL(url);
    const make = routes[`${u.host}${u.pathname}`];
    return make ? make() : new Response("nicht da", { status: 404 });
  };

describe("isBlockedIp", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.50",
    "169.254.169.254",
    "100.101.102.103", // Tailscale
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:192.168.0.1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
    "ff02::1",
    "kein-ip",
  ])("sperrt %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  it.each([
    "93.184.216.34",
    "8.8.8.8",
    "100.63.0.1",
    "100.128.0.1",
    "172.32.0.1",
    "2606:4700:4700::1111",
  ])("erlaubt %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(false);
  });
});

describe("parseWebUrl", () => {
  it.each([
    "ftp://example.com/",
    "file:///etc/passwd",
    "http://localhost/",
    "http://127.0.0.1/",
    "http://2130706433/", // 127.0.0.1 als Zahl
    "http://0x7f.0.0.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://100.101.102.103/",
    "http://cockpit.tail1234.ts.net/",
    "http://drucker.local/",
    "http://example.com:8080/",
    "http://user:pass@example.com/",
    "nur text",
  ])("lehnt %s ab", (u) => {
    expect(() => parseWebUrl(u)).toThrow(WebFetchError);
  });

  it("erlaubt normale Adressen", () => {
    expect(parseWebUrl("https://example.com/rezept?x=1").hostname).toBe("example.com");
    expect(parseWebUrl("http://example.com:80/").port).toBe("");
  });
});

describe("fetchPage", () => {
  it("lädt eine Seite und liefert HTML", async () => {
    const net = fakeNet({ "example.com/a": () => html("<p>Hallo</p>") });
    const r = await fetchPage("https://example.com/a", {
      resolver: publicResolver,
      fetchImpl: net,
    });
    expect(r.html).toBe("<p>Hallo</p>");
    expect(r.url).toBe("https://example.com/a");
  });

  it("lehnt Namen ab, die auf interne Adressen zeigen", async () => {
    const seen: string[] = [];
    await expect(
      fetchPage("https://boese.example/", {
        resolver: async () => ["192.168.0.50"],
        fetchImpl: fakeNet({}, seen),
      }),
    ).rejects.toMatchObject({ code: "blocked" });
    expect(seen).toEqual([]);
  });

  it("lehnt ab, wenn nur eine von mehreren Adressen intern ist", async () => {
    await expect(
      fetchPage("https://mix.example/", {
        resolver: async () => ["93.184.216.34", "10.0.0.5"],
        fetchImpl: fakeNet({}),
      }),
    ).rejects.toMatchObject({ code: "blocked" });
  });

  it("prüft jeden Sprung einer Weiterleitung (Umleitung auf Heimnetz)", async () => {
    const seen: string[] = [];
    const net = fakeNet(
      {
        "example.com/start": () =>
          new Response(null, { status: 302, headers: { location: "http://192.168.0.50/admin" } }),
      },
      seen,
    );
    await expect(
      fetchPage("https://example.com/start", { resolver: publicResolver, fetchImpl: net }),
    ).rejects.toMatchObject({ code: "blocked" });
    expect(seen.some((u) => u.includes("192.168.0.50"))).toBe(false);
  });

  it("prüft auch Weiterleitungen auf Namen, die intern auflösen", async () => {
    const net = fakeNet({
      "example.com/start": () =>
        new Response(null, { status: 301, headers: { location: "https://intern.example/x" } }),
    });
    await expect(
      fetchPage("https://example.com/start", {
        resolver: async (h) => (h === "intern.example" ? ["10.0.0.1"] : ["93.184.216.34"]),
        fetchImpl: net,
      }),
    ).rejects.toMatchObject({ code: "blocked" });
  });

  it("folgt Weiterleitungen bis 3, danach Fehler", async () => {
    const loop = fakeNet({
      "example.com/a": () => new Response(null, { status: 302, headers: { location: "/b" } }),
      "example.com/b": () => new Response(null, { status: 302, headers: { location: "/c" } }),
      "example.com/c": () => new Response(null, { status: 302, headers: { location: "/d" } }),
      "example.com/d": () => new Response(null, { status: 302, headers: { location: "/e" } }),
      "example.com/e": () => html("zu spät"),
    });
    await expect(
      fetchPage("https://example.com/a", { resolver: publicResolver, fetchImpl: loop }),
    ).rejects.toMatchObject({ code: "redirects" });

    const ok = fakeNet({
      "example.com/a": () => new Response(null, { status: 302, headers: { location: "/b" } }),
      "example.com/b": () => html("angekommen"),
    });
    const r = await fetchPage("https://example.com/a", { resolver: publicResolver, fetchImpl: ok });
    expect(r.html).toBe("angekommen");
    expect(r.url).toBe("https://example.com/b");
  });

  it("bricht bei zu großer Antwort ab (Header und Stream)", async () => {
    const byHeader = fakeNet({
      "example.com/gross": () => html("x", { "content-length": String(3 * 1024 * 1024) }),
    });
    await expect(
      fetchPage("https://example.com/gross", { resolver: publicResolver, fetchImpl: byHeader }),
    ).rejects.toMatchObject({ code: "too-large" });

    const big = "a".repeat(2 * 1024 * 1024 + 10);
    const byStream = fakeNet({ "example.com/gross": () => html(big) });
    await expect(
      fetchPage("https://example.com/gross", { resolver: publicResolver, fetchImpl: byStream }),
    ).rejects.toMatchObject({ code: "too-large" });
  });

  it("liest nur HTML", async () => {
    const net = fakeNet({
      "example.com/bild": () => new Response("PNG", { headers: { "content-type": "image/png" } }),
    });
    await expect(
      fetchPage("https://example.com/bild", { resolver: publicResolver, fetchImpl: net }),
    ).rejects.toMatchObject({ code: "not-html" });
  });

  it("beachtet robots.txt", async () => {
    const net = fakeNet({
      "example.com/robots.txt": () =>
        new Response("User-agent: *\nDisallow: /privat/", { status: 200 }),
      "example.com/privat/x": () => html("geheim"),
      "example.com/offen": () => html("ok"),
    });
    await expect(
      fetchPage("https://example.com/privat/x", { resolver: publicResolver, fetchImpl: net }),
    ).rejects.toMatchObject({ code: "robots" });
    await expect(
      fetchPage("https://example.com/offen", { resolver: publicResolver, fetchImpl: net }),
    ).resolves.toMatchObject({ html: "ok" });
  });

  it("meldet Bot-Schutz ehrlich", async () => {
    const net = fakeNet({ "shop.example/p": () => new Response("blockiert", { status: 503 }) });
    await expect(
      fetchPage("https://shop.example/p", { resolver: publicResolver, fetchImpl: net }),
    ).rejects.toThrow(/Bot-Schutz/);
  });

  it("sendet den eigenen User-Agent", async () => {
    let ua = "";
    const net: FetchImpl = async (_u, init) => {
      ua = String((init.headers as Record<string, string>)["user-agent"]);
      return html("ok");
    };
    await fetchPage("https://example.com/", { resolver: publicResolver, fetchImpl: net });
    expect(ua).toBe("Cockpit-Recherche (privat)");
  });
});

describe("robotsAllows", () => {
  it("Allow schlägt kürzeres Disallow, längste Regel gewinnt", () => {
    const r = "User-agent: *\nDisallow: /a/\nAllow: /a/offen";
    expect(robotsAllows(r, "/a/zu")).toBe(false);
    expect(robotsAllows(r, "/a/offen/x")).toBe(true);
    expect(robotsAllows(r, "/b")).toBe(true);
  });
  it("leeres Disallow erlaubt alles, eigener Name hat Vorrang", () => {
    expect(robotsAllows("User-agent: *\nDisallow:", "/x")).toBe(true);
    expect(
      robotsAllows(
        "User-agent: *\nDisallow: /\n\nUser-agent: Cockpit-Recherche\nDisallow: /nur-das",
        "/x",
      ),
    ).toBe(true);
  });
});
