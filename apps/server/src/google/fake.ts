/**
 * Nachbau der benötigten Google-Schnittstellen für Tests (nie echtes Google, nie echte Daten).
 * Wird als `fetch` in den GoogleClient eingesetzt.
 */
export interface FakeMail {
  id: string;
  from: string;
  subject: string;
  body: string;
  date?: string;
  labels?: string[];
  threadId?: string;
  /** Kopf List-Unsubscribe */
  unsubscribe?: string;
}

export interface FakeCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  start: { date?: string; dateTime?: string; timeZone?: string };
  end: { date?: string; dateTime?: string; timeZone?: string };
  recurrence?: string[];
  extendedProperties?: { private?: Record<string, string> };
  attendees?: unknown[];
}

export class FakeGoogle {
  email = "test@example.com";
  refreshTokens = new Set(["refresh-1"]);
  accessCounter = 0;
  validAccess = new Set<string>();
  revoked: string[] = [];
  calls: string[] = [];
  /** Kalender: id → { summary, events } */
  calendars = new Map<string, { summary: string; events: Map<string, FakeCalendarEvent> }>();
  mails: FakeMail[] = [];
  drafts: { id: string; raw: string; threadId?: string }[] = [];
  /** Bei der Anmeldung erteilte Berechtigungen */
  scope = "openid email";
  /** Aufrufe von messages/batchModify */
  modified: { ids: string[]; add: string[]; remove: string[] }[] = [];
  /** Verlauf des Postfachs: jede mit `addMail` eingegangene Mail ist ein Eintrag */
  historyId = 100;
  history: { id: number; mailId: string }[] = [];
  /** Ältere Verlaufsstände kennt Google nicht mehr (dann 404) */
  historyFloor = 0;
  private idSeq = 0;
  /** Nächster Aufruf dieser Art antwortet mit diesem Fehlercode */
  failNext = new Map<string, number>();

  constructor() {
    this.calendars.set("primary", { summary: "Hauptkalender", events: new Map() });
  }

  /** Neue Mail kommt an (mit Verlaufseintrag, wie bei Gmail) */
  addMail(mail: FakeMail) {
    this.mails.push(mail);
    this.history.push({ id: ++this.historyId, mailId: mail.id });
  }

  private newId(prefix: string) {
    return `${prefix}${++this.idSeq}`;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.pathname;
    this.calls.push(`${method} ${path}`);
    const json = (data: unknown, status = 200) =>
      new Response(status === 204 ? null : JSON.stringify(data), {
        status,
        headers: { "content-type": "application/json" },
      });
    const fail = this.failNext.get(`${method} ${path}`);
    if (fail) {
      this.failNext.delete(`${method} ${path}`);
      return json({ error: { message: "Fehler (Test)" } }, fail);
    }

    // --- OAuth
    if (path === "/token") {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("grant_type") === "authorization_code") {
        if (form.get("code") !== "gueltiger-code") return json({ error: "invalid_grant" }, 400);
        const access = `access-${++this.accessCounter}`;
        this.validAccess.add(access);
        return json({
          access_token: access,
          refresh_token: "refresh-1",
          expires_in: 3600,
          scope: this.scope,
        });
      }
      if (!this.refreshTokens.has(form.get("refresh_token") ?? ""))
        return json({ error: "invalid_grant" }, 400);
      const access = `access-${++this.accessCounter}`;
      this.validAccess.add(access);
      return json({ access_token: access, expires_in: 3600 });
    }
    if (path === "/revoke") {
      this.revoked.push(url.searchParams.get("token") ?? "");
      return json({});
    }

    // --- ab hier nur mit gültigem Zugriffstoken
    const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
    if (!this.validAccess.has(token))
      return json({ error: { message: "Anmeldung ungültig" } }, 401);
    if (path === "/v1/userinfo") return json({ email: this.email });

    // --- Kalender
    const cal = /^\/calendar\/v3\/(.*)$/.exec(path)?.[1];
    if (cal !== undefined) return this.calendar(cal, method, url, init, json);

    // --- Gmail
    const gm = /^\/gmail\/v1\/users\/me\/(.*)$/.exec(path)?.[1];
    if (gm !== undefined) return this.gmail(gm, method, url, init, json);

    return json({ error: { message: `Unbekannter Pfad ${path}` } }, 404);
  };

  private calendar(
    path: string,
    method: string,
    url: URL,
    init: RequestInit | undefined,
    json: (d: unknown, s?: number) => Response,
  ): Response {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path === "users/me/calendarList") {
      return json({
        items: [...this.calendars].map(([id, c]) => ({
          id,
          summary: c.summary,
          ...(id === "primary" ? { primary: true } : {}),
        })),
      });
    }
    if (path === "calendars" && method === "POST") {
      const id = this.newId("cal");
      this.calendars.set(id, { summary: body.summary, events: new Map() });
      return json({ id, summary: body.summary }, 200);
    }
    const m = /^calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path);
    if (!m) return json({ error: { message: "Unbekannt" } }, 404);
    const calendar = this.calendars.get(decodeURIComponent(m[1] as string));
    if (!calendar) return json({ error: { message: "Kalender nicht gefunden" } }, 404);
    const eventId = m[2] ? decodeURIComponent(m[2]) : undefined;
    if (!eventId && method === "GET") {
      const items = [...calendar.events.values()];
      const min = url.searchParams.get("timeMin");
      const max = url.searchParams.get("timeMax");
      const day = (e: FakeCalendarEvent) => (e.start.date ?? e.start.dateTime ?? "").slice(0, 10);
      return json({
        items: items.filter(
          (e) => (!min || day(e) >= min.slice(0, 10)) && (!max || day(e) <= max.slice(0, 10)),
        ),
      });
    }
    if (!eventId && method === "POST") {
      const id = this.newId("ev");
      const ev = { ...body, id } as FakeCalendarEvent;
      calendar.events.set(id, ev);
      return json(ev);
    }
    if (eventId && method === "PUT") {
      if (!calendar.events.has(eventId)) return json({ error: { message: "Nicht gefunden" } }, 404);
      const ev = { ...body, id: eventId } as FakeCalendarEvent;
      calendar.events.set(eventId, ev);
      return json(ev);
    }
    if (eventId && method === "DELETE") {
      if (!calendar.events.delete(eventId))
        return json({ error: { message: "Nicht gefunden" } }, 404);
      return json({}, 204);
    }
    return json({ error: { message: "Nicht unterstützt" } }, 400);
  }

  private gmail(
    path: string,
    method: string,
    url: URL,
    init: RequestInit | undefined,
    json: (d: unknown, s?: number) => Response,
  ): Response {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
    if (path === "labels") {
      return json({
        labels: [
          { id: "INBOX", name: "INBOX" },
          { id: "Label_priv", name: "Cockpit-privat" },
        ],
      });
    }
    if (path === "profile")
      return json({ emailAddress: this.email, historyId: String(this.historyId) });
    if (path === "history") {
      const start = Number(url.searchParams.get("startHistoryId"));
      if (start < this.historyFloor)
        return json({ error: { message: "Requested entity was not found." } }, 404);
      const max = Number(url.searchParams.get("maxResults") ?? 100);
      const after = Number(url.searchParams.get("pageToken") ?? start);
      const items = this.history.filter((h) => h.id > after);
      const page = items.slice(0, max);
      return json({
        history: page.map((h) => ({
          id: String(h.id),
          messagesAdded: [
            {
              message: {
                id: h.mailId,
                labelIds: this.mails.find((m) => m.id === h.mailId)?.labels ?? ["INBOX"],
              },
            },
          ],
        })),
        historyId: String(this.historyId),
        ...(items.length > max ? { nextPageToken: String(page.at(-1)?.id) } : {}),
      });
    }
    if (path === "messages" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const excluded = [...q.matchAll(/-label:(\S+)/g)].map((m) => m[1]);
      const max = Number(url.searchParams.get("maxResults") ?? 20);
      const words = q.split(/\s+/).filter((w) => w && !w.includes(":") && !w.startsWith("-"));
      // Kleine Auswahl der Gmail-Suche: in:inbox, category:, is:read/unread, -is:starred, older_than:
      const labelsOf = (m: FakeMail) => m.labels ?? ["INBOX"];
      const ageDays = (m: FakeMail) =>
        (Date.now() - Date.parse(m.date ?? "2026-11-10T06:00:00Z")) / 86_400_000;
      const older = /older_than:(\d+)([dmy])/.exec(q);
      const olderDays = older ? Number(older[1]) * { d: 1, m: 30, y: 365 }[older[2] as "d"] : 0;
      const category = /category:(\w+)/.exec(q)?.[1];
      const hits = this.mails.filter(
        (m) =>
          (!q.includes("in:inbox") || labelsOf(m).includes("INBOX")) &&
          (!category ||
            category === "primary" ||
            labelsOf(m).includes(`CATEGORY_${category.toUpperCase()}`)) &&
          (!q.includes("is:read") || !labelsOf(m).includes("UNREAD")) &&
          (!q.includes("-is:starred") || !labelsOf(m).includes("STARRED")) &&
          (!older || ageDays(m) > olderDays) &&
          words.every((w) => `${m.from} ${m.subject} ${m.body}`.toLowerCase().includes(w)) &&
          !(excluded.includes("cockpit-privat") && m.labels?.includes("Label_priv")) &&
          !(q.includes("category:primary") && m.labels?.includes("CATEGORY_PROMOTIONS")),
      );
      return json({
        messages: hits.slice(0, max).map((m) => ({ id: m.id, threadId: m.threadId ?? m.id })),
      });
    }
    const one = /^messages\/([^/]+)$/.exec(path);
    if (one && method === "GET") {
      const mail = this.mails.find((m) => m.id === one[1]);
      if (!mail) return json({ error: { message: "Nicht gefunden" } }, 404);
      const headers = [
        { name: "From", value: mail.from },
        { name: "Subject", value: mail.subject },
        { name: "Date", value: mail.date ?? "Tue, 10 Nov 2026 07:00:00 +0100" },
        ...(mail.unsubscribe ? [{ name: "List-Unsubscribe", value: mail.unsubscribe }] : []),
      ];
      return json({
        id: mail.id,
        threadId: mail.threadId ?? mail.id,
        labelIds: mail.labels ?? ["INBOX"],
        snippet: mail.body.slice(0, 80),
        internalDate: String(Date.parse(mail.date ?? "2026-11-10T06:00:00Z")),
        payload: {
          mimeType: "multipart/alternative",
          headers,
          parts: [
            { mimeType: "text/plain", body: { data: b64(mail.body) } },
            { mimeType: "text/html", body: { data: b64(`<p>${mail.body}</p>`) } },
          ],
        },
      });
    }
    if (path === "messages/batchModify" && method === "POST") {
      const body = JSON.parse(String(init?.body));
      const add: string[] = body.addLabelIds ?? [];
      const remove: string[] = body.removeLabelIds ?? [];
      this.modified.push({ ids: body.ids, add, remove });
      for (const m of this.mails) {
        if (!body.ids.includes(m.id)) continue;
        const labels = new Set(m.labels ?? ["INBOX"]);
        for (const l of remove) labels.delete(l);
        for (const l of add) labels.add(l);
        m.labels = [...labels];
      }
      return json({}, 204);
    }
    if (path === "drafts" && method === "POST") {
      const body = JSON.parse(String(init?.body));
      const id = this.newId("dr");
      this.drafts.push({ id, raw: body.message.raw, threadId: body.message.threadId });
      return json({ id, message: { id: this.newId("m") } });
    }
    return json({ error: { message: "Nicht unterstützt" } }, 400);
  }
}
