import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { applyTextSize, readTextSize } from "../../textSize";
import { Anzeige } from "./Anzeige";

describe("Anzeige", () => {
  afterEach(() => {
    localStorage.clear();
    applyTextSize("normal");
  });

  it("Klein gilt sofort und bleibt für dieses Gerät gespeichert", async () => {
    render(<Anzeige />);
    expect(screen.getByRole("button", { name: /Normal/ })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: /Klein/ }));
    expect(document.documentElement.dataset.schrift).toBe("klein");
    expect(readTextSize()).toBe("klein");
    await userEvent.click(screen.getByRole("button", { name: /Normal/ }));
    expect(document.documentElement.dataset.schrift).toBeUndefined();
    expect(readTextSize()).toBe("normal");
  });
});
