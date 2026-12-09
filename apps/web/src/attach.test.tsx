import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AttachContext,
  AttachMenu,
  type AttachMenuState,
  type Attachment,
  attachmentLine,
  parseAttachment,
  useAttachProps,
} from "./attach";
import { ChatSheet } from "./chat/ChatSheet";
import { AssistantNameContext } from "./context";
import { mockApi } from "./test/api-mock";

describe("Anhang: Format", () => {
  it("Bezugszeile mit Art, Titel, Details und id; die Blase zeigt nur Art und Titel", () => {
    const line = attachmentLine({
      kind: "todo",
      label: "Steuer [2026]",
      detail: "fällig 12.11.",
      ref: "t1",
    });
    expect(line).toBe("[Bezug: Todo „Steuer 2026“ · fällig 12.11. · id t1]");
    expect(parseAttachment(`${line}\nBitte verschieben`)).toEqual({
      chip: "Todo „Steuer 2026“",
      rest: "Bitte verschieben",
    });
    expect(parseAttachment("Ohne Bezug")).toEqual({ chip: null, rest: "Ohne Bezug" });
  });
});

/** Eine Zeile wie in den Listen: Tipp öffnet den Editor, langes Drücken den Bezug */
function Row() {
  const attach = useAttachProps();
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        {...(attach({
          kind: "todo",
          label: "Steuer",
          detail: "fällig 12.11.",
          ref: "t1",
        }) as object)}
      >
        Steuer
      </button>
    </li>
  );
}

function Harness({ onDiscuss }: { onDiscuss: (a: Attachment) => void }) {
  const [menu, setMenu] = useState<AttachMenuState>(null);
  return (
    <AssistantNameContext.Provider value="Mia">
      <AttachContext.Provider value={setMenu}>
        <ul>
          <Row />
        </ul>
        <AttachMenu state={menu} onClose={() => setMenu(null)} onDiscuss={onDiscuss} />
      </AttachContext.Provider>
    </AssistantNameContext.Provider>
  );
}

describe("Anhang: langes Drücken", () => {
  it("nach 500 ms öffnet sich das Menü, der folgende Tipp öffnet nicht den Editor", async () => {
    vi.useFakeTimers();
    const onDiscuss = vi.fn();
    render(<Harness onDiscuss={onDiscuss} />);
    const row = screen.getByRole("button", { name: /^Steuer/ });
    fireEvent.pointerDown(row, { pointerType: "touch", clientX: 10, clientY: 10 });
    act(() => vi.advanceTimersByTime(499));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("dialog", { name: "Todo „Steuer“" })).toBeInTheDocument();
    fireEvent.pointerUp(row);
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false"); // kein Editor in der Zeile
    vi.useRealTimers();

    await userEvent.click(screen.getByRole("button", { name: "Mit Mia besprechen" }));
    expect(onDiscuss).toHaveBeenCalledWith({
      kind: "todo",
      label: "Steuer",
      detail: expect.stringContaining("fällig"),
      ref: "t1",
    });
  });

  it("Bewegen (Scrollen) bricht das lange Drücken ab", () => {
    vi.useFakeTimers();
    render(<Harness onDiscuss={vi.fn()} />);
    const row = screen.getByRole("button", { name: /^Steuer/ });
    fireEvent.pointerDown(row, { pointerType: "touch", clientX: 10, clientY: 10 });
    fireEvent.pointerCancel(row);
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("Rechtsklick mit der Maus öffnet das Menü am Zeiger", () => {
    render(<Harness onDiscuss={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Steuer/ }), {
      clientX: 100,
      clientY: 120,
    });
    expect(screen.getByRole("dialog")).toHaveClass("attach-menu-pointer");
  });
});

describe("Anhang im Chat", () => {
  it("zeigt den Chip, sendet die Bezugszeile mit und zeigt sie in der Blase als Chip", async () => {
    const api = mockApi({
      "GET /api/chat/session": { id: "s1", messages: [] },
      "GET /api/werkzeuge": [],
      "POST /api/chat": () =>
        new Response(
          'data: {"type":"start","messageId":"a1"}\n\ndata: {"type":"finish"}\n\ndata: [DONE]\n\n',
          {
            headers: { "content-type": "text/event-stream" },
          },
        ),
    });
    const onClear = vi.fn();
    render(
      <ChatSheet
        open
        onClose={vi.fn()}
        name="Mia"
        area="Todos"
        detail=""
        attachment={{ kind: "todo", label: "Steuer", detail: "fällig 12.11.", ref: "t1" }}
        onAttachmentClear={onClear}
      />,
    );
    expect(await screen.findByText("Steuer")).toBeInTheDocument();
    const field = screen.getByLabelText("Nachricht");
    expect(field).toHaveAttribute("placeholder", "Was soll Mia damit tun?");
    await userEvent.type(field, "Auf Freitag schieben");
    await userEvent.click(screen.getByRole("button", { name: "Senden" }));
    await waitFor(() => expect(api.sent("POST", "/api/chat")).toHaveLength(1));
    const sent = api.sent("POST", "/api/chat")[0]?.body.message.parts[0].text;
    expect(sent).toBe("[Bezug: Todo „Steuer“ · fällig 12.11. · id t1]\nAuf Freitag schieben");
    expect(onClear).toHaveBeenCalled();
    expect(await screen.findByText("Todo „Steuer“")).toHaveClass("mechip");
    expect(screen.queryByText(/\[Bezug:/)).not.toBeInTheDocument();
  });
});
