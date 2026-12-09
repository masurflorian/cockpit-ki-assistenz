import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_PAGES, type ScannerDeps, UNDO_MS, useScanner } from "./useScanner";

const file = (name: string) => new File(["x"], name, { type: "image/jpeg" });

function deps(over: Partial<ScannerDeps> = {}): ScannerDeps {
  return {
    prepare: vi.fn(async (f: Blob) => ({
      url: `blob:${(f as File).name}`,
      width: 300,
      height: 400,
    })),
    render: vi.fn(
      async (_p, i: number) => new File(["jpg"], `scan-${i + 1}.jpg`, { type: "image/jpeg" }),
    ),
    upload: vi.fn(async () => ({ created: [], duplicates: [] })),
    release: vi.fn(),
    ...over,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

const names = (s: ReturnType<typeof useScanner>) => s.live.map((p) => (p.file as File).name);

describe("Scanner: Seiten verwalten", () => {
  it("Seiten hinzufügen, Zähler und aktive Seite", async () => {
    const { result } = renderHook(() => useScanner(deps()));
    await act(() => result.current.add([file("a.jpg"), file("b.jpg")]));
    expect(result.current.count).toBe(2);
    expect(names(result.current)).toEqual(["a.jpg", "b.jpg"]);
    expect((result.current.active?.file as File | undefined)?.name).toBe("a.jpg");
    expect(result.current.active?.corners[0]).toEqual({ x: 0.04, y: 0.04 });
  });

  it("löschen: 5 s lang zurückholbar, danach endgültig weg", async () => {
    vi.useFakeTimers();
    const d = deps();
    const { result } = renderHook(() => useScanner(d));
    await act(() => result.current.add([file("a.jpg"), file("b.jpg"), file("c.jpg")]));
    const b = result.current.live[1]?.id as string;

    act(() => result.current.remove(b));
    expect(result.current.count).toBe(2);
    // Die Zeile bleibt als „gelöscht“ stehen
    expect(result.current.pages.find((p) => p.id === b)?.deleted).toBe(true);
    act(() => vi.advanceTimersByTime(UNDO_MS - 100));
    act(() => result.current.undo(b));
    expect(names(result.current)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);

    act(() => result.current.remove(b));
    act(() => vi.advanceTimersByTime(UNDO_MS));
    expect(result.current.pages.map((p) => (p.file as File).name)).toEqual(["a.jpg", "c.jpg"]);
    expect(d.release).toHaveBeenCalledWith("blob:b.jpg");
  });

  it("Reihenfolge ändern (früher/später), gelöschte Zeilen werden übersprungen", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useScanner(deps()));
    await act(() => result.current.add([file("a.jpg"), file("b.jpg"), file("c.jpg")]));
    const [a, b, c] = result.current.live.map((p) => p.id) as [string, string, string];
    act(() => result.current.move(c, -1));
    expect(names(result.current)).toEqual(["a.jpg", "c.jpg", "b.jpg"]);
    act(() => result.current.move(a, -1)); // schon vorn: bleibt
    act(() => result.current.remove(c));
    act(() => result.current.move(a, 1));
    expect(names(result.current)).toEqual(["b.jpg", "a.jpg"]);
    expect(result.current.pages.map((p) => p.id)).toEqual([c, b, a]);
  });

  it("Drehen, Filter für eine oder alle Seiten, Ecken zurücksetzen", async () => {
    const { result } = renderHook(() => useScanner(deps()));
    await act(() => result.current.add([file("a.jpg"), file("b.jpg")]));
    const [a] = result.current.live.map((p) => p.id) as [string];
    act(() => result.current.rotate(a));
    act(() => result.current.rotate(a));
    act(() =>
      result.current.update(a, {
        corners: [
          { x: 0.1, y: 0.1 },
          { x: 0.9, y: 0.1 },
          { x: 0.9, y: 0.9 },
          { x: 0.1, y: 0.9 },
        ],
      }),
    );
    act(() => result.current.update(a, { filter: "sw" }));
    expect(result.current.live.map((p) => p.filter)).toEqual(["sw", "original"]);
    act(() => result.current.setFilterAll("sw"));
    expect(result.current.live.map((p) => p.filter)).toEqual(["sw", "sw"]);
    act(() => result.current.reset(a));
    expect(result.current.live[0]).toMatchObject({
      rotation: 2,
      corners: [{ x: 0.04, y: 0.04 }, {}, {}, {}],
    });
  });

  it("Fertig: rechnet alle Seiten in Reihenfolge und legt sie als ein Dokument ab", async () => {
    const d = deps();
    const { result } = renderHook(() => useScanner(d));
    await act(() => result.current.add([file("a.jpg"), file("b.jpg")]));
    const [a, b] = result.current.live.map((p) => p.id) as [string, string];
    act(() => result.current.move(b, -1));
    await act(async () => {
      await result.current.finish();
    });
    expect(d.render).toHaveBeenCalledTimes(2);
    const firstCall = vi.mocked(d.render).mock.calls[0] as [{ file: Blob }, number];
    expect((firstCall[0].file as File).name).toBe("b.jpg");
    expect(vi.mocked(d.upload).mock.calls[0]?.[0].map((f) => f.name)).toEqual([
      "scan-1.jpg",
      "scan-2.jpg",
    ]);
    expect(a).toBeTruthy();
  });

  it("Upload fehlgeschlagen: Seiten bleiben, Fehlermeldung, erneut versuchen geht", async () => {
    let fail = true;
    const d = deps({
      upload: vi.fn(async () => {
        if (fail) throw new Error("Server nicht erreichbar");
        return { created: [], duplicates: [] };
      }),
    });
    const { result } = renderHook(() => useScanner(d));
    await act(() => result.current.add([file("a.jpg")]));
    let r: unknown;
    await act(async () => {
      r = await result.current.finish();
    });
    expect(r).toBeNull();
    expect(result.current.error).toContain("Server nicht erreichbar");
    expect(result.current.count).toBe(1);
    fail = false;
    await act(async () => {
      r = await result.current.finish();
    });
    expect(r).toEqual({ created: [], duplicates: [] });
  });

  it("nicht lesbares Bild: verständliche Meldung, die anderen Seiten kommen trotzdem", async () => {
    const d = deps({
      prepare: vi.fn(async (f: Blob) => {
        if ((f as File).name === "kaputt.jpg") throw new Error("decode");
        return { url: "blob:x", width: 10, height: 10 };
      }),
    });
    const { result } = renderHook(() => useScanner(d));
    await act(() => result.current.add([file("kaputt.jpg"), file("b.jpg")]));
    expect(result.current.count).toBe(1);
    expect(result.current.error).toContain("Nicht lesbar: kaputt.jpg");
  });

  it("höchstens 40 Seiten; ab 30 ein Hinweis", async () => {
    const { result } = renderHook(() => useScanner(deps()));
    await act(() => result.current.add(Array.from({ length: 30 }, (_, i) => file(`${i}.jpg`))));
    expect(result.current.nearLimit).toBe(true);
    expect(result.current.full).toBe(false);
    await act(() => result.current.add(Array.from({ length: 15 }, (_, i) => file(`x${i}.jpg`))));
    expect(result.current.count).toBe(MAX_PAGES);
    expect(result.current.full).toBe(true);
    expect(result.current.error).toContain("Höchstens 40 Seiten");
  });
});
