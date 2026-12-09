import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CropEditor, moveCorner } from "./CropEditor";
import { type Corners, defaultCorners } from "./imageOps";
import { ScannerSheet } from "./ScannerSheet";
import type { ScannerDeps } from "./useScanner";

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

/** Bildverarbeitung nachgebaut: kein Canvas in jsdom */
function deps(): ScannerDeps {
  return {
    prepare: vi.fn(async (f: Blob) => ({
      url: `blob:${(f as File).name}`,
      width: 300,
      height: 400,
    })),
    render: vi.fn(
      async (p, i: number) =>
        new File([(p.file as File).name], `scan-${i + 1}.jpg`, { type: "image/jpeg" }),
    ),
    upload: vi.fn(async () => ({ created: [], duplicates: [] })),
    thumb: vi.fn(async () => "blob:thumb"),
    release: vi.fn(),
  };
}

async function withPages(n: number) {
  const d = deps();
  const onClose = vi.fn();
  const onUploaded = vi.fn();
  render(<ScannerSheet deps={d} onClose={onClose} onUploaded={onUploaded} />);
  await userEvent.upload(
    screen.getByLabelText("Seiten aus der Galerie wählen"),
    Array.from({ length: n }, (_, i) => photo(`foto${i + 1}.jpg`)),
  );
  await screen.findByText(`Seite 1 von ${n}`);
  return { d, onClose, onUploaded };
}

describe("Scanner: Zuschneiden", () => {
  it("Griff per Pfeiltaste um 1 Pixel verschieben", async () => {
    const onChange = vi.fn();
    render(
      <CropEditor
        src="blob:x"
        width={100}
        height={200}
        corners={defaultCorners(1, 1)}
        onChange={onChange}
      />,
    );
    const handle = screen.getByRole("button", { name: "Ecke oben links verschieben" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    const last = onChange.mock.calls.at(-1)?.[0] as Corners;
    expect(last[0].x).toBeCloseTo(0.05);
    expect(last[0].y).toBeCloseTo(0.045);
    expect(last[1]).toEqual({ x: 0.96, y: 0.04 });
  });

  it("Ecken bleiben im Bild und dürfen sich nicht überkreuzen", () => {
    const c = defaultCorners(1, 1);
    expect(moveCorner(c, 0, { x: -0.5, y: -0.3 }, 100, 100)[0]).toEqual({ x: 0, y: 0 });
    expect(moveCorner(c, 2, { x: 1.2, y: 1.7 }, 100, 100)[2]).toEqual({ x: 1, y: 1 });
    // oben links über die rechte Kante hinaus: Viereck wäre überkreuzt, also bleibt es
    expect(moveCorner(c, 0, { x: 0.99, y: 0.5 }, 100, 100)).toBe(c);
  });
});

describe("Scanner: Blatt", () => {
  it("leer: Einstieg mit Aufnehmen und Galerie, ohne Fertig", () => {
    render(<ScannerSheet deps={deps()} onClose={vi.fn()} onUploaded={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Dokument scannen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Seite aufnehmen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aus Galerie" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fertig" })).not.toBeInTheDocument();
    expect(
      screen.getByText("Dokumente liegen verschlüsselt auf deinem Server"),
    ).toBeInTheDocument();
    // Kamera über das System (capture), Galerie mit Mehrfachauswahl
    expect(screen.getByLabelText("Seite fotografieren")).toHaveAttribute("capture", "environment");
    expect(screen.getByLabelText("Seiten aus der Galerie wählen")).toHaveAttribute("multiple");
  });

  it("Seitenleiste: Seiten wählen, löschen und zurückholen", async () => {
    await withPages(2);
    expect(screen.getAllByRole("button", { name: /^Seite \d öffnen$/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Seite 2 öffnen" }));
    expect(screen.getByText("Seite 2 von 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Seite 1 löschen" }));
    expect(screen.getByText("gelöscht")).toBeInTheDocument();
    expect(screen.getByText("Seite 1 von 1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getAllByRole("button", { name: /^Seite \d öffnen$/ })).toHaveLength(2);
  });

  it("Abbrechen mit Seiten fragt nach; „Weiter scannen“ behält, „Verwerfen“ schließt", async () => {
    const { onClose } = await withPages(2);
    await userEvent.click(screen.getByRole("button", { name: "Scanner schließen" }));
    expect(screen.getByText("Verwerfen? 2 Seiten gehen verloren.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Weiter scannen" }));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Fertig: lädt alle Seiten in der gewählten Reihenfolge hoch und schließt", async () => {
    const { d, onClose, onUploaded } = await withPages(3);
    await userEvent.click(screen.getByRole("button", { name: "Seite 3 früher" }));
    await userEvent.click(screen.getByRole("button", { name: "Fertig · 3 Seiten" }));
    await waitFor(() => expect(d.upload).toHaveBeenCalledTimes(1));
    const files = vi.mocked(d.upload).mock.calls[0]?.[0] as File[];
    expect(files.map((f) => f.name)).toEqual(["scan-1.jpg", "scan-2.jpg", "scan-3.jpg"]);
    // Inhalt verrät die Herkunft: Seite 3 steht jetzt an zweiter Stelle
    expect(await Promise.all(files.map((f) => f.text()))).toEqual([
      "foto1.jpg",
      "foto3.jpg",
      "foto2.jpg",
    ]);
    expect(onUploaded).toHaveBeenCalledWith({ created: [], duplicates: [] });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Upload fehlgeschlagen: Seiten bleiben, Knopf „Erneut“", async () => {
    const d = deps();
    vi.mocked(d.upload).mockRejectedValueOnce(new Error("Server nicht erreichbar"));
    render(<ScannerSheet deps={d} onClose={vi.fn()} onUploaded={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText("Seiten aus der Galerie wählen"), photo("a.jpg"));
    await userEvent.click(await screen.findByRole("button", { name: "Fertig · 1 Seite" }));
    expect(await screen.findByText(/Server nicht erreichbar/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Erneut" }));
    await waitFor(() => expect(d.upload).toHaveBeenCalledTimes(2));
  });

  it("Drehen und Filter wirken auf die Seite", async () => {
    await withPages(1);
    await userEvent.click(screen.getByRole("button", { name: "Drehen" }));
    expect(screen.getByRole("button", { name: "Drehen (90°)" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Schwarzweiß" }));
    expect(screen.getByRole("button", { name: "Schwarzweiß" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
