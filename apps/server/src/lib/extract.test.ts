import { describe, expect, it } from "vitest";
import { durationMinutes, extractPage } from "./extract.js";

const page = (head: string, body = "<p>x</p>") =>
  `<!doctype html><html><head><title>Testseite</title>${head}</head><body>${body}</body></html>`;

const ld = (obj: unknown) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

describe("durationMinutes", () => {
  it("liest ISO-Dauern", () => {
    expect(durationMinutes("PT30M")).toBe(30);
    expect(durationMinutes("PT1H30M")).toBe(90);
    expect(durationMinutes("P0DT45M")).toBe(45);
    expect(durationMinutes("P1DT2H")).toBe(26 * 60);
    expect(durationMinutes("kaputt")).toBeUndefined();
    expect(durationMinutes("PT0M")).toBeUndefined();
  });
});

describe("extractPage: Rezept", () => {
  const recipe = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Erfundener Linsentopf",
    recipeYield: ["4", "4 Portionen"],
    prepTime: "PT15M",
    cookTime: "PT30M",
    recipeIngredient: ["200 g Linsen", "1 Zwiebel", "<b>1 EL</b> Öl"],
    recipeInstructions: [
      { "@type": "HowToStep", text: "Zwiebel würfeln." },
      { "@type": "HowToStep", text: "Alles kochen." },
    ],
  };

  it("liest ein vollständiges Rezept, Gesamtzeit aus Vorbereitung + Kochen", () => {
    const r = extractPage(page(ld(recipe)), "https://example.com/r").recipe;
    expect(r).toMatchObject({
      titel: "Erfundener Linsentopf",
      portionen: 4,
      vorbereitungMin: 15,
      kochenMin: 30,
      gesamtMin: 45,
      schritte: ["Zwiebel würfeln.", "Alles kochen."],
    });
    expect(r?.zutaten).toEqual(["200 g Linsen", "1 Zwiebel", "1 EL Öl"]);
    expect(r?.abschnitte).toBeUndefined();
  });

  it("nimmt totalTime, wenn die Seite sie nennt", () => {
    const r = extractPage(
      page(ld({ ...recipe, totalTime: "PT1H" })),
      "https://example.com/r",
    ).recipe;
    expect(r?.gesamtMin).toBe(60);
  });

  it("findet das Rezept in @graph und kennt Schritt-Abschnitte", () => {
    const graph = {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "Blog" },
        {
          "@type": ["Recipe", "Thing"],
          name: "Kuchen",
          recipeIngredient: ["Mehl"],
          recipeInstructions: [
            {
              "@type": "HowToSection",
              name: "Teig",
              itemListElement: [{ "@type": "HowToStep", text: "Rühren." }],
            },
            {
              "@type": "HowToSection",
              name: "Backen",
              itemListElement: [{ "@type": "HowToStep", text: "Backen." }],
            },
          ],
        },
      ],
    };
    const r = extractPage(page(ld(graph)), "https://example.com/k").recipe;
    expect(r?.schritte).toEqual(["Rühren.", "Backen."]);
    expect(r?.abschnitte).toEqual([
      { titel: "Teig", schritte: ["Rühren."] },
      { titel: "Backen", schritte: ["Backen."] },
    ]);
  });

  it("teilt eine Anweisung als Text in Schritte", () => {
    const r = extractPage(
      page(
        ld({
          "@type": "Recipe",
          name: "X",
          recipeIngredient: ["a"],
          recipeInstructions: "Eins.\nZwei.",
        }),
      ),
      "https://example.com/x",
    ).recipe;
    expect(r?.schritte).toEqual(["Eins.", "Zwei."]);
  });

  it("überspringt kaputtes JSON-LD ohne Absturz", () => {
    const html = page(
      '<script type="application/ld+json">{kaputt</script>',
      "<article><p>Text genug zum Lesen hier.</p></article>",
    );
    const r = extractPage(html, "https://example.com/x");
    expect(r.recipe).toBeUndefined();
  });
});

describe("extractPage: Produkt und Text", () => {
  it("liest Produkte mit Preis, Währung und Händler", () => {
    const p = extractPage(
      page(
        ld({
          "@type": "Product",
          name: "Erfundene Lampe",
          offers: {
            "@type": "Offer",
            price: "29,90",
            priceCurrency: "EUR",
            seller: { name: "Lampenhaus" },
          },
        }),
      ),
      "https://example.com/p",
    ).products;
    expect(p).toEqual([
      { name: "Erfundene Lampe", preis: 29.9, waehrung: "EUR", haendler: "Lampenhaus" },
    ]);
  });

  it("liest AggregateOffer und Angebotslisten", () => {
    const p = extractPage(
      page(
        ld({
          "@type": "Product",
          name: "Tisch",
          offers: [{ "@type": "AggregateOffer", lowPrice: 120, priceCurrency: "EUR" }],
        }),
      ),
      "https://example.com/p",
    ).products;
    expect(p[0]).toMatchObject({ name: "Tisch", preis: 120, waehrung: "EUR" });
  });

  it("liefert lesbaren Text als Markdown, ohne Skripte und Bilder, gekürzt", () => {
    const long = "<p>Satz. </p>".repeat(3000);
    const html = page(
      "",
      `<article><h1>Überschrift</h1><script>alert(1)</script><img src="http://x/y.png"><p>Absatz mit <a href="https://a.example">Link</a>.</p>${long}</article>`,
    );
    const r = extractPage(html, "https://example.com/a");
    expect(r.text).toContain("Absatz mit [Link](https://a.example/).");
    expect(r.text).not.toContain("alert");
    expect(r.text).not.toContain("y.png");
    expect(r.text.length).toBeLessThanOrEqual(10_000);
  });
});
