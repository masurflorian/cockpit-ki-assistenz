import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { mockApi } from "../../test/api-mock";
import { Ich } from "../Ich";

describe("Ich-Navigation", () => {
  it("öffnet eine Unterseite und kommt zurück (Route wie in App)", async () => {
    mockApi({});
    const mem = memoryLocation({ path: "/ich", record: true });
    render(
      <Router hook={mem.hook}>
        <Route path="/ich/:seite?">
          <Ich />
        </Route>
      </Router>,
    );
    await userEvent.click(await screen.findByRole("link", { name: /Freigaben/ }));
    expect(mem.history.at(-1)).toBe("/ich/freigaben");
    expect(screen.queryByText("Diese Seite gibt es nicht.")).toBeNull();
    expect(await screen.findByRole("heading", { name: "Freigaben" })).toBeTruthy();
  });
});
