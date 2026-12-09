import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RichText, toBlocks } from "./RichText";

describe("RichText", () => {
  it("Aufzählungen stehen untereinander, fett bleibt fett", () => {
    const { container } = render(
      <RichText
        text={
          "Beide erledigt:\n- **Flammkuchen:** Creme Vega\n- **Auflauf:** 1 EL Hefeflocken\n\nRückgängig geht in der Aktivität."
        }
      />,
    );
    const items = container.querySelectorAll("ul > li");
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector("strong")?.textContent).toBe("Flammkuchen:");
    expect(container.querySelectorAll("p")).toHaveLength(2);
  });

  it("Liste in einer Zeile wird trotzdem getrennt, normale Bindestriche nicht", () => {
    expect(toBlocks("Erledigt: - **A:** eins - **B:** zwei")).toEqual([
      { kind: "p", lines: ["Erledigt:"] },
      { kind: "ul", items: ["**A:** eins", "**B:** zwei"] },
    ]);
    expect(toBlocks("Spinat - Nudel - Auflauf")).toEqual([
      { kind: "p", lines: ["Spinat - Nudel - Auflauf"] },
    ]);
  });

  it("nummerierte Listen und Zeilenumbrüche im Absatz", () => {
    const { container } = render(
      <RichText text={"1. Zwiebeln\n2. Lauch\nZeile eins\nZeile zwei"} />,
    );
    expect(container.querySelectorAll("ol > li")).toHaveLength(2);
    expect(container.querySelectorAll("p br")).toHaveLength(1);
  });
});
