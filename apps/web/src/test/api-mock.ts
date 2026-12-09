import { vi } from "vitest";

// biome-ignore lint/suspicious/noExplicitAny: Testdaten sind beliebig geformt
type Body = any;
type Handler = (req: { url: URL; method: string; body: Body }) => unknown;

/**
 * Ersetzt `fetch` durch einen Nachbau des Servers. Schlüssel: "GET /api/todos".
 * Nicht vorgesehene Aufrufe liefern 404, damit Tests nicht unbemerkt ins Leere laufen.
 */
export function mockApi(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; path: string; body: Body }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString(), "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    const body =
      typeof init?.body === "string"
        ? JSON.parse(init.body)
        : init?.body instanceof FormData
          ? init.body
          : undefined;
    calls.push({ method, path: url.pathname, body });
    const route = routes[`${method} ${url.pathname}`];
    if (route === undefined) {
      return new Response(JSON.stringify({ error: `Nicht gemockt: ${method} ${url.pathname}` }), {
        status: 404,
      });
    }
    const result =
      typeof route === "function" ? await (route as Handler)({ url, method, body }) : route;
    if (result instanceof Response) return result;
    return result === null
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(result), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
  });
  vi.stubGlobal("fetch", fn);
  return {
    calls,
    /** Alle Aufrufe einer Art, z. B. sent("PATCH", "/api/todos/t1") */
    sent: (method: string, path: string) =>
      calls.filter((c) => c.method === method && c.path === path),
  };
}

export const todo = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  title: "Steuer",
  notes: null,
  dueDate: "2026-11-12",
  priority: 0,
  recurrence: null,
  doneAt: null,
  source: "manuell",
  createdAt: "2026-11-01T08:00:00.000Z",
  updatedAt: "2026-11-01T08:00:00.000Z",
  ...over,
});
