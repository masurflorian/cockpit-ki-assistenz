import type { Document } from "@cockpit/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Duplicate } from "../api";
import type { Filter, PageInput } from "./capture";
import { type Corners, defaultCorners } from "./imageOps";

/** Serverlimit für ein Dokument */
export const MAX_PAGES = 40;
/** Ab hier ein Hinweis, dass das Limit naht */
export const WARN_PAGES = 30;
/** So lange lässt sich eine gelöschte Seite zurückholen */
export const UNDO_MS = 5000;
/** Miniatur erst neu rechnen, wenn eine Weile nichts geändert wurde */
const THUMB_DELAY_MS = 250;

export interface ScanPage {
  id: string;
  /** Originalfoto (bleibt unverändert, gerechnet wird erst beim „Fertig“) */
  file: Blob;
  /** Verkleinertes Bild für den Editor */
  preview: { url: string; width: number; height: number };
  /** relativ (0 bis 1) zum Bild */
  corners: Corners;
  rotation: number;
  filter: Filter;
  /** Miniatur des Ergebnisses (entzerrt, gedreht, Filter) */
  thumb: string | null;
  /** Gelöscht, aber noch 5 s zurückholbar (die Zeile bleibt stehen) */
  deleted: boolean;
}

export interface UploadResult {
  created: Document[];
  duplicates: Duplicate[];
}

/** Was der Scanner von außen braucht (im Test ersetzt, im Browser Canvas und Server) */
export interface ScannerDeps {
  prepare(file: Blob): Promise<{ url: string; width: number; height: number }>;
  render(page: PageInput, index: number): Promise<File>;
  upload(files: File[]): Promise<UploadResult>;
  thumb?(previewUrl: string, page: Omit<PageInput, "file">): Promise<string>;
  release?(url: string): void;
}

type Status = "bereit" | "laedt" | "sendet";

let counter = 0;
const newPageId = () => `seite-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Zustand des Scanners: Seiten, aktive Seite, Löschen mit Rückgängig, Reihenfolge, Abschluss. */
export function useScanner(deps: ScannerDeps) {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("bereit");
  const [error, setError] = useState("");
  /** Letztes Ablegen ist fehlgeschlagen (Knopf „Erneut“) */
  const [failed, setFailed] = useState(false);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const undoTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const thumbTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const release = useCallback((p: ScanPage) => {
    depsRef.current.release?.(p.preview.url);
    if (p.thumb) depsRef.current.release?.(p.thumb);
  }, []);

  // Beim Schließen: Zeitgeber stoppen, Bilder freigeben
  useEffect(() => {
    const undo = undoTimers.current;
    const thumbs = thumbTimers.current;
    return () => {
      for (const t of undo.values()) clearTimeout(t);
      for (const t of thumbs.values()) clearTimeout(t);
      for (const p of pagesRef.current) release(p);
    };
  }, [release]);

  const patch = useCallback((id: string, change: Partial<ScanPage>) => {
    setPages((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)));
  }, []);

  /** Miniatur neu rechnen (entprellt), damit Drehen und Filter in der Seitenleiste sichtbar werden */
  const refreshThumb = useCallback(
    (id: string, delay = THUMB_DELAY_MS) => {
      const make = depsRef.current.thumb;
      if (!make) return;
      clearTimeout(thumbTimers.current.get(id));
      thumbTimers.current.set(
        id,
        setTimeout(() => {
          thumbTimers.current.delete(id);
          const p = pagesRef.current.find((x) => x.id === id);
          if (!p) return;
          make(p.preview.url, p)
            .then((url) => {
              const old = pagesRef.current.find((x) => x.id === id)?.thumb;
              if (old) depsRef.current.release?.(old);
              patch(id, { thumb: url });
            })
            .catch(() => undefined); // ohne Miniatur geht es auch
        }, delay),
      );
    },
    [patch],
  );

  const live = pages.filter((p) => !p.deleted);

  const add = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setError("");
      const room = MAX_PAGES - pagesRef.current.filter((p) => !p.deleted).length;
      if (room <= 0) {
        setError(`Höchstens ${MAX_PAGES} Seiten pro Dokument. Lege dieses erst ab.`);
        return;
      }
      setStatus("laedt");
      let firstId: string | null = null;
      const failed: string[] = [];
      for (const file of files.slice(0, room)) {
        try {
          const preview = await depsRef.current.prepare(file);
          const page: ScanPage = {
            id: newPageId(),
            file,
            preview,
            corners: defaultCorners(1, 1),
            rotation: 0,
            filter: "original",
            thumb: null,
            deleted: false,
          };
          firstId ??= page.id;
          setPages((list) => [...list, page]);
          pagesRef.current = [...pagesRef.current, page];
          refreshThumb(page.id, 0);
        } catch {
          failed.push(file.name || "Bild");
        }
      }
      if (firstId) setActiveId(firstId);
      const messages = [
        failed.length > 0 ? `Nicht lesbar: ${failed.join(", ")}. Versuch ein anderes Foto.` : "",
        files.length > room ? `Höchstens ${MAX_PAGES} Seiten pro Dokument.` : "",
      ].filter(Boolean);
      setError(messages.join(" "));
      setStatus("bereit");
    },
    [refreshThumb],
  );

  const remove = useCallback(
    (id: string) => {
      const list = pagesRef.current;
      const index = list.findIndex((p) => p.id === id);
      if (index < 0) return;
      patch(id, { deleted: true });
      // Die aktive Seite wechselt auf die Nachbarin
      setActiveId((current) => {
        if (current !== id) return current;
        const others = list.filter((p) => !p.deleted && p.id !== id);
        const after = list.slice(index + 1).find((p) => !p.deleted);
        return after?.id ?? others.at(-1)?.id ?? null;
      });
      undoTimers.current.set(
        id,
        setTimeout(() => {
          undoTimers.current.delete(id);
          const gone = pagesRef.current.find((p) => p.id === id);
          if (gone) release(gone);
          setPages((l) => l.filter((p) => p.id !== id));
        }, UNDO_MS),
      );
    },
    [patch, release],
  );

  const undo = useCallback(
    (id: string) => {
      clearTimeout(undoTimers.current.get(id));
      undoTimers.current.delete(id);
      patch(id, { deleted: false });
      setActiveId(id);
    },
    [patch],
  );

  /** Seite eine Stelle früher (−1) oder später (+1), gelöschte Zeilen werden übersprungen */
  const move = useCallback((id: string, delta: -1 | 1) => {
    setPages((list) => {
      const from = list.findIndex((p) => p.id === id);
      if (from < 0) return list;
      let to = from + delta;
      while (to >= 0 && to < list.length && list[to]?.deleted) to += delta;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const [page] = next.splice(from, 1);
      next.splice(to, 0, page as ScanPage);
      return next;
    });
  }, []);

  const update = useCallback(
    (id: string, change: Partial<Pick<ScanPage, "corners" | "rotation" | "filter">>) => {
      patch(id, change);
      pagesRef.current = pagesRef.current.map((p) => (p.id === id ? { ...p, ...change } : p));
      refreshThumb(id);
    },
    [patch, refreshThumb],
  );

  const rotate = useCallback(
    (id: string) => {
      const p = pagesRef.current.find((x) => x.id === id);
      if (p) update(id, { rotation: (p.rotation + 1) % 4 });
    },
    [update],
  );

  const reset = useCallback(
    (id: string) => update(id, { corners: defaultCorners(1, 1) }),
    [update],
  );

  const setFilterAll = useCallback(
    (filter: Filter) => {
      for (const p of pagesRef.current) if (!p.deleted) update(p.id, { filter });
    },
    [update],
  );

  /** Alle Seiten in voller Auflösung rechnen und als ein Dokument ablegen. Bei Fehler bleiben die Seiten. */
  const finish = useCallback(async (): Promise<UploadResult | null> => {
    const pagesNow = pagesRef.current.filter((p) => !p.deleted);
    if (pagesNow.length === 0) return null;
    setStatus("sendet");
    setError("");
    setFailed(false);
    try {
      const files: File[] = [];
      // nacheinander: höchstens ein großes Bild im Speicher
      for (const [i, p] of pagesNow.entries()) files.push(await depsRef.current.render(p, i));
      const result = await depsRef.current.upload(files);
      setStatus("bereit");
      return result;
    } catch (e) {
      setError(
        e instanceof Error
          ? `Ablegen hat nicht geklappt: ${e.message}`
          : "Ablegen hat nicht geklappt.",
      );
      setFailed(true);
      setStatus("bereit");
      return null;
    }
  }, []);

  const active = live.find((p) => p.id === activeId) ?? live[0] ?? null;

  return {
    pages,
    live,
    count: live.length,
    nearLimit: live.length >= WARN_PAGES,
    full: live.length >= MAX_PAGES,
    active,
    activeIndex: active ? live.indexOf(active) : -1,
    setActive: setActiveId,
    status,
    failed,
    error,
    setError,
    add,
    remove,
    undo,
    move,
    update,
    rotate,
    reset,
    setFilterAll,
    finish,
  };
}

export type Scanner = ReturnType<typeof useScanner>;
