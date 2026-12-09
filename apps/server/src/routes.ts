import {
  ContractInputSchema,
  ContractPatchSchema,
  DOCUMENT_CATEGORIES,
  DOCUMENT_COLLECTIONS,
  DocumentPatchSchema,
  EventCreateSchema,
  EventPatchSchema,
  IsoDateSchema,
  MailAccountPatchSchema,
  MailCleanupSchema,
  NEWS_RUBRICS,
  type NewsRubric,
  NewsSettingsSchema,
  ShoppingAddSchema,
  ShoppingSectionSchema,
  TodoCreateSchema,
  TodoPatchSchema,
} from "@cockpit/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { TOOL_CATEGORIES, TOOL_LABELS, type ToolName } from "./chat/tools.js";
import { usageSummary } from "./chat/usage.js";
import type { Db } from "./db/index.js";
import { GoogleError } from "./google/client.js";
import { body } from "./lib/body.js";
import {
  DEFAULT_NAMING,
  DOCUMENT_TYPE_LIST,
  DOCUMENT_TYPES,
  isDocumentType,
  resolveNaming,
} from "./lib/doc-naming.js";
import { AppError, notFound } from "./lib/errors.js";
import { fixAssistantName } from "./lib/stt.js";
import { addDays, todayIn } from "./lib/time.js";
import { buildGraph } from "./modules/graph.js";
import { buildHome } from "./modules/home.js";
import {
  draftFor,
  type LetterFields,
  letterFileName,
  letterPdf,
  letterText,
} from "./modules/letters.js";
import { acceptProposal } from "./modules/proposal-actions.js";
import type { ProposalKind } from "./modules/proposals.js";
import { searchAll } from "./modules/search.js";
import { systemInfo } from "./modules/system.js";
import { essenRoutes } from "./routes-essen.js";
import { listenRoutes } from "./routes-listen.js";
import { teilenRoutes } from "./routes-teilen.js";
import type { Services } from "./services.js";
import { getSetting, setSetting, settingSchemas } from "./settings.js";

const LetterFieldsSchema = z.object({
  senderName: z.string().max(80).optional(),
  senderAddress: z.string().max(400).optional(),
  recipientAddress: z.string().max(400).optional(),
  place: z.string().max(60).optional(),
  date: z.iso.date().optional(),
  contractNumber: z.string().max(80).optional(),
}) satisfies z.ZodType<LetterFields>;

/** REST-Endpunkte für die Oberfläche. Direkte Bedienung durch Tom wird nicht im KI-Protokoll geführt. */
export function apiRoutes(s: Services, db: Db): Hono {
  const api = new Hono();

  // ---------- Heute ----------
  api.get("/heute", (c) => c.json(s.today()));
  // Startseite: Zeitleiste des Tages (?tag=JJJJ-MM-TT), Kacheln, „Aktuell“, Schlagzeilen
  api.get("/home", (c) => {
    const tag = c.req.query("tag");
    const day = tag ? IsoDateSchema.safeParse(tag).data : undefined;
    if (tag && !day) throw new AppError(400, "Ungültiges Datum.");
    return c.json(buildHome({ ...s, timeZone: s.timeZone, proposals: s.mailProposals }, day));
  });
  // Zähler im Dock (erweiterbar: Büro kommt mit den Mails dazu)
  api.get("/zaehler", (c) =>
    c.json({
      buero: s.mails.unreadCount(),
      essen: s.shopping.openCount(),
      listen: s.todos.list({ limit: 500 }).length,
    }),
  );

  // ---------- Vorschläge der Assistentin (Karten im Chat) ----------
  api.get("/proposals", (c) => {
    const kind = c.req.query("kind") as ProposalKind | undefined;
    const status = c.req.query("status") as "open" | "accepted" | "declined" | undefined;
    return c.json({ proposals: s.proposals.list({ kind, status }) });
  });
  // Recherche: der Zustand (läuft / fertig / Fehler) kommt aus dem Dienst, ein hängender Lauf gilt als gescheitert
  api.get("/proposals/:id", (c) => {
    const p = s.proposals.get(c.req.param("id"));
    return c.json(
      p.kind === "research" && p.status === "accepted" ? { ...p, result: s.research.state(p) } : p,
    );
  });
  api.post("/proposals/:id/accept", async (c) => {
    const id = c.req.param("id");
    // Recherche läuft im Hintergrund: Annehmen startet sie nur, das Ergebnis kommt später in den Vorschlag
    if (s.proposals.get(id).kind === "research") return c.json(s.research.accept(id), 200);
    // Einkaufs-Karte: der Klick nennt nur die Nummern der gewählten Zutaten aus dem gespeicherten Vorschlag
    const body = z
      .object({ selected: z.array(z.number().int().min(0).max(1000)).max(100).optional() })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new AppError(400, "Ungültige Auswahl.");
    return c.json(
      acceptProposal(s, id, body.data.selected ? { selected: body.data.selected } : {}),
      200,
    );
  });
  api.post("/proposals/:id/decline", (c) => {
    s.proposals.decline(c.req.param("id"));
    return c.json({ status: "declined" });
  });
  // Zustand des Servers (nur lesen)
  api.get("/system", (c) =>
    c.json(
      systemInfo({
        dataDir: s.dataDir,
        google: s.google.status().connected,
        preview: s.preview,
        websearch: s.research.searchConfigured,
        websearchUsage: s.research.searchConfigured ? s.research.searchUsage() : undefined,
        startedAt: performance.now(),
      }),
    ),
  );
  // ---------- Suche über alles, nach Thema gruppiert (ohne Begriff: „Zuletzt und bald“) ----------
  api.get("/suche", (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length === 1) throw new AppError(400, "Bitte mindestens 2 Zeichen eingeben");
    return c.json({ groups: searchAll(s, q) });
  });

  // ---------- Todos ----------
  api.get("/todos", (c) => c.json(s.todos.list({ done: c.req.query("erledigt") === "1" })));
  api.post("/todos", async (c) =>
    c.json(s.todos.create(await body(c, TodoCreateSchema)).todo, 201),
  );
  api.patch("/todos/:id", async (c) =>
    c.json(s.todos.update(c.req.param("id"), await body(c, TodoPatchSchema)).todo),
  );
  api.post("/todos/:id/erledigen", (c) => {
    const { todo, next } = s.todos.complete(c.req.param("id"));
    return c.json({ todo, next });
  });
  api.post("/todos/:id/wieder-oeffnen", (c) => c.json(s.todos.reopen(c.req.param("id")).todo));
  api.delete("/todos/:id", (c) => {
    s.todos.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  // ---------- Dokumente ----------
  api.get("/dokumente", (c) =>
    c.json(
      s.documents.list({
        q: c.req.query("q"),
        category: c.req.query("kategorie"),
        area: c.req.query("bereich"),
        collection: DOCUMENT_COLLECTIONS.find((x) => x === c.req.query("sammlung")),
      }),
    ),
  );
  api.post("/dokumente", async (c) => {
    let form: Record<string, string | File | (string | File)[]>;
    try {
      form = await c.req.parseBody({ all: true });
    } catch {
      throw new AppError(400, "Ungültiger Upload");
    }
    const raw = form.dateien ?? form.datei ?? [];
    const files = (Array.isArray(raw) ? raw : [raw]).filter((f): f is File => f instanceof File);
    const uploads = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        type: f.type,
        data: new Uint8Array(await f.arrayBuffer()),
      })),
    );
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
    const doc = await s.documents.create(uploads, {
      name: text(form.name),
      category: text(form.kategorie),
      keepDuplicate: form.duplikat === "behalten",
    });
    return c.json(doc, 201);
  });
  // Namensschema je Art und private Kategorien (vor den Routen mit :id)
  const namingState = () => {
    const stored = getSetting(db, "documents");
    const rules = resolveNaming(stored.naming);
    return {
      types: DOCUMENT_TYPE_LIST.map((art) => ({
        art,
        category: DOCUMENT_TYPES[art],
        rule: rules[art],
        default: DEFAULT_NAMING[art],
      })),
      privateCategories: stored.privateCategories,
      senderAliases: stored.senderAliases,
      ownName: stored.ownName,
    };
  };
  api.get("/dokumente/benennung", (c) => c.json(namingState()));
  api.put("/dokumente/benennung", async (c) => {
    const patch = await body(
      c,
      z.object({
        naming: settingSchemas.documents.shape.naming,
        privateCategories: z.array(z.enum(DOCUMENT_CATEGORIES)).optional(),
        senderAliases: z
          .record(z.string().trim().min(1).max(80), z.string().trim().min(1).max(60))
          .optional(),
        ownName: z.string().trim().max(60).optional(),
      }),
    );
    const unknown = Object.keys(patch.naming).filter((a) => !isDocumentType(a));
    if (unknown.length > 0) throw new AppError(400, `Unbekannte Art: ${unknown.join(", ")}`);
    // Nur Abweichungen vom Standard speichern, damit spätere Standard-Verbesserungen ankommen
    const naming = Object.fromEntries(
      Object.entries(patch.naming).filter(
        ([art, rule]) =>
          JSON.stringify(rule) !==
          JSON.stringify(DEFAULT_NAMING[art as keyof typeof DEFAULT_NAMING]),
      ),
    );
    const current = getSetting(db, "documents");
    setSetting(db, "documents", {
      naming,
      privateCategories: patch.privateCategories ?? current.privateCategories,
      senderAliases: patch.senderAliases ?? current.senderAliases,
      ownName: patch.ownName ?? current.ownName,
    });
    return c.json(namingState());
  });
  api.get("/dokumente/:id", (c) => c.json(s.documents.get(c.req.param("id"))));
  // Gelesener Text (zum Prüfen der Texterkennung), nur in der Oberfläche
  api.get("/dokumente/:id/text", (c) => {
    const id = c.req.param("id");
    s.documents.get(id); // 404, wenn es das Dokument nicht gibt
    return c.json({ pages: s.documents.pages(id) });
  });
  api.get("/dokumente/:id/datei", (c) => {
    const doc = s.documents.get(c.req.param("id"));
    const safe = doc.name.replace(/[^\p{L}\p{N}._ -]/gu, "_");
    return c.body(s.documents.file(doc.id) as unknown as ArrayBuffer, 200, {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(safe)}.pdf`,
      "cache-control": "private, no-store",
    });
  });
  api.post("/dokumente/:id/neu-lesen", (c) => {
    s.documents.requeue(c.req.param("id"));
    return c.json(s.documents.get(c.req.param("id")));
  });
  api.patch("/dokumente/:id", async (c) =>
    c.json(s.documents.update(c.req.param("id"), await body(c, DocumentPatchSchema))),
  );
  api.delete("/dokumente/:id", (c) => {
    s.documents.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  // ---------- Mails ----------
  const googleFail = (e: unknown): never => {
    if (e instanceof GoogleError) {
      if (e.status === 404) throw new AppError(404, "Diese Mail gibt es im Postfach nicht mehr.");
      throw new AppError(503, `Gmail antwortet nicht: ${e.message}`);
    }
    throw e;
  };
  api.get("/postfaecher", (c) => c.json(s.mails.accounts()));
  // Vorschläge aus Mails: „Ja“ legt über die vorhandenen Dienste an (rückgängig in der Aktivität)
  api.get("/mail-vorschlaege", (c) => c.json(s.mailProposals.open()));
  api.post("/mail-vorschlaege/:id/ja", (c) =>
    c.json(s.mailProposals.accept(c.req.param("id"), s.activity)),
  );
  api.post("/mail-vorschlaege/:id/nein", (c) => c.json(s.mailProposals.decline(c.req.param("id"))));
  api.get("/absender", (c) =>
    c.json(s.mails.senders().map(({ id, pattern, verdict }) => ({ id, pattern, verdict }))),
  );
  api.patch("/postfaecher/:id", async (c) =>
    c.json(s.mails.updateAccount(c.req.param("id"), await body(c, MailAccountPatchSchema))),
  );
  // ---------- Nachrichten (tagesschau, fremder Text) ----------
  api.get("/nachrichten/einstellungen", (c) => c.json(getSetting(db, "news")));
  api.put("/nachrichten/einstellungen", async (c) =>
    c.json(setSetting(db, "news", await body(c, NewsSettingsSchema))),
  );
  api.get("/nachrichten/bild/:id", async (c) => {
    const img = await s.news.image(c.req.param("id"));
    if (!img) return c.body(null, 404);
    return c.body(img.data as unknown as ArrayBuffer, 200, {
      "content-type": img.type,
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
    });
  });
  api.post("/nachrichten/aktualisieren", async (c) => {
    await s.news.refresh({ force: false }).catch((e) => {
      throw new AppError(503, e instanceof Error ? e.message : "Die tagesschau antwortet nicht.");
    });
    return c.json(s.news.status());
  });
  api.get("/nachrichten", (c) => {
    const r = c.req.query("rubrik") ?? "wichtig";
    if (!(NEWS_RUBRICS as readonly string[]).includes(r))
      throw new AppError(400, "Diese Rubrik gibt es nicht.");
    return c.json({ items: s.news.list(r as NewsRubric), status: s.news.status() });
  });
  api.put("/nachrichten/:id/merken", (c) => c.json(s.news.save(c.req.param("id"), true)));
  api.delete("/nachrichten/:id/merken", (c) => c.json(s.news.save(c.req.param("id"), false)));

  // „Heute im Postfach“ (POST schreibt neu)
  api.get("/mails/heute", (c) => c.json(s.mailDigest.today()));
  api.post("/mails/heute", async (c) => {
    await s.mailDigest.write({ force: true }).catch(googleFail);
    return c.json(s.mailDigest.today());
  });
  // Postfach aufräumen: Vorschau, dann Archivieren mit dem Token (nie Löschen); Rückgängig über die Aktivität
  api.get("/postfaecher/:id/aufraeumen", async (c) =>
    c.json(await s.mailCleanup.preview(c.req.param("id")).catch(googleFail)),
  );
  api.post("/postfaecher/:id/aufraeumen", async (c) => {
    const input = await body(c, MailCleanupSchema);
    const r = await s.mailCleanup.run(c.req.param("id"), input.token, input.groups);
    const logId = s.activity.record({
      tool: "postfach_aufraeumen",
      category: "destruktiv",
      input: { groups: input.groups },
      approval: "oberflaeche",
      summary: r.summary,
      changes: [r.change],
    });
    return c.json({ archived: r.archived, logId });
  });
  api.get("/mails", (c) =>
    c.json(
      s.mails.list({
        accountId: c.req.query("konto") || undefined,
        limit: Number(c.req.query("limit")) || undefined,
      }),
    ),
  );
  // Abruf auf Zuruf (höchstens einmal pro Minute; mit ?jetzt=1 sofort)
  api.post("/mails/abrufen", async (c) => {
    const neu = await s.mails.sync({ force: c.req.query("jetzt") === "1" }).catch(googleFail);
    return c.json({ neu });
  });
  api.get("/mails/:id", async (c) =>
    c.json(await s.mails.detail(c.req.param("id")).catch(googleFail)),
  );
  api.patch("/mails/:id", async (c) => {
    const { read } = await body(c, z.object({ read: z.boolean() }));
    return c.json(s.mails.setRead(c.req.param("id"), read));
  });

  // ---------- Verträge ----------
  api.get("/vertraege", (c) => c.json(s.contracts.list({ status: c.req.query("status") })));
  api.get("/vertraege/:id", (c) => c.json(s.contracts.get(c.req.param("id"))));
  api.post("/vertraege", async (c) => {
    const input = await body(c, ContractInputSchema);
    if (input.documentId) s.documents.get(input.documentId); // 404, wenn es das Dokument nicht gibt
    return c.json(s.contracts.create(input).contract, 201);
  });
  api.patch("/vertraege/:id", async (c) =>
    c.json(s.contracts.update(c.req.param("id"), await body(c, ContractPatchSchema)).contract),
  );
  // Kündigungsschreiben: Vorschau (Blöcke + Text) und PDF zum Herunterladen. Gesendet wird nie etwas.
  const letterFor = async (c: Context) => {
    const contract = s.contracts.get(c.req.param("id") as string);
    const raw: unknown = await c.req.json().catch(() => ({}));
    const parsed = z.object({ fields: LetterFieldsSchema.optional() }).safeParse(raw ?? {});
    if (!parsed.success) throw new AppError(400, z.prettifyError(parsed.error));
    const model = draftFor(db, contract, parsed.data.fields ?? {}, todayIn(s.timeZone));
    return { contract, model };
  };
  api.post("/vertraege/:id/kuendigung", async (c) => {
    const { model } = await letterFor(c);
    return c.json({ model, text: letterText(model) });
  });
  api.post("/vertraege/:id/kuendigung.pdf", async (c) => {
    const { contract, model } = await letterFor(c);
    const pdf = await letterPdf(model);
    return c.body(pdf as unknown as ArrayBuffer, 200, {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${letterFileName(contract.provider)}"`,
      "cache-control": "private, no-store",
    });
  });
  api.post("/vertraege/:id/erinnerung", (c) =>
    c.json(s.contracts.remindNext(c.req.param("id")).contract),
  );
  api.delete("/vertraege/:id", (c) => {
    s.contracts.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  // ---------- Benachrichtigungen (Web Push) ----------
  api.get("/push/status", (c) =>
    c.json({
      configured: s.push.configured,
      publicKey: s.push.configured ? s.push.publicKey() : null,
      devices: s.push.list(),
    }),
  );
  api.post("/push/abo", async (c) => {
    const input = await body(
      c,
      z.object({
        endpoint: z.string().max(1000),
        keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
        label: z.string().trim().max(80).default("Gerät"),
      }),
    );
    return c.json(
      s.push.subscribe({ endpoint: input.endpoint, keys: input.keys }, input.label),
      201,
    );
  });
  api.delete("/push/geraete/:id", (c) => {
    s.push.remove(c.req.param("id"));
    return c.body(null, 204);
  });
  api.post("/push/test", async (c) => {
    const result = await s.push.send(
      {
        title: "Cockpit",
        body: "Testmeldung: Benachrichtigungen funktionieren.",
        url: "/einstellungen/benachrichtigungen",
        tag: "test",
      },
      c.req.query("geraet"),
    );
    return c.json(result);
  });
  // Welche Meldungen kommen und wann (Antwort immer die vollständige Einstellung)
  api.get("/push/einstellungen", (c) => c.json(getSetting(db, "notifications")));
  api.put("/push/einstellungen", async (c) => {
    const input = await body(c, settingSchemas.notifications);
    const daysBefore = [...new Set(input.deadlines.daysBefore)].sort((a, b) => b - a);
    return c.json(
      setSetting(db, "notifications", { ...input, deadlines: { ...input.deadlines, daysBefore } }),
    );
  });

  // ---------- Sprachnachrichten ----------
  // Audio nur im Arbeitsspeicher: wird erkannt und verworfen, nie gespeichert oder geloggt.
  api.post("/sprache", async (c) => {
    let form: Record<string, string | File | (string | File)[]>;
    try {
      form = await c.req.parseBody();
    } catch {
      throw new AppError(400, "Ungültige Aufnahme");
    }
    const file = form.audio;
    if (!(file instanceof File) || file.size === 0)
      throw new AppError(400, "Keine Aufnahme erhalten");
    if (file.size > 10 * 1024 * 1024) throw new AppError(400, "Die Aufnahme ist zu groß");
    const type = file.type || "audio/webm";
    if (!/^(audio|video)\//.test(type)) throw new AppError(400, "Das ist keine Audioaufnahme");
    const { text, audioSeconds, uncertain } = await s.transcriber.transcribe(
      new Uint8Array(await file.arrayBuffer()),
      type,
    );
    const name = getSetting(db, "assistant").name;
    const fixed = fixAssistantName(text, name);
    if (!fixed) throw new AppError(400, "Ich habe nichts verstanden. Sprich bitte noch einmal.");
    // Unsicher erkannte Wörter so schreiben wie im Text (der korrigierte Name zählt nicht als unsicher)
    const unsure = [...new Set((uncertain ?? []).map((w) => fixAssistantName(w, name)))].filter(
      (w) => w && w !== name,
    );
    return c.json({
      text: fixed,
      audioSeconds,
      durationSec: Math.max(1, Math.round(audioSeconds ?? 0)),
      uncertain: unsure,
    });
  });

  // ---------- Kalender ----------
  api.get("/termine", (c) => {
    const today = todayIn(s.timeZone);
    return c.json(
      s.events.list(c.req.query("von") ?? today, c.req.query("bis") ?? addDays(today, 30)),
    );
  });
  api.get("/termine/:id", (c) => c.json(s.events.get(c.req.param("id"))));
  api.post("/termine", async (c) => {
    const { event, conflicts } = s.events.create(await body(c, EventCreateSchema));
    return c.json({ event, conflicts }, 201);
  });
  api.patch("/termine/:id", async (c) => {
    const { event, conflicts } = s.events.update(
      c.req.param("id"),
      await body(c, EventPatchSchema),
    );
    return c.json({ event, conflicts });
  });
  api.delete("/termine/:id", (c) => {
    s.events.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  // ---------- Einkauf ----------
  api.get("/einkauf", (c) => c.json({ items: s.shopping.list(), frequent: s.shopping.frequent() }));
  api.post("/einkauf", async (c) => {
    const { items } = await body(c, z.object({ items: z.array(ShoppingAddSchema).min(1).max(50) }));
    return c.json(s.shopping.add(items).items, 201);
  });
  api.patch("/einkauf/:id", async (c) => {
    const patch = await body(
      c,
      z.object({
        checked: z.boolean().optional(),
        name: z.string().max(120).optional(),
        quantity: z.string().max(60).nullable().optional(),
        section: ShoppingSectionSchema.optional(),
      }),
    );
    const id = c.req.param("id");
    let item = s.shopping.list().find((i) => i.id === id);
    if (patch.name !== undefined || patch.quantity !== undefined || patch.section !== undefined) {
      item = s.shopping.update(id, patch).item;
    }
    if (patch.checked !== undefined) item = s.shopping.setChecked(id, patch.checked).item;
    if (!item) throw notFound("Artikel");
    return c.json(item);
  });
  api.post("/einkauf/leeren", (c) => c.json({ count: s.shopping.clearChecked().count }));

  // ---------- Wissen ----------
  api.get("/wissen", (c) => c.json(s.knowledge.list()));
  api.get("/wissen/graph", (c) => c.json(buildGraph(s.knowledge.list())));
  api.get("/wissen/papierkorb", (c) => c.json(s.knowledge.trash()));
  api.get("/wissen/suche", async (c) =>
    c.json(await s.knowledge.search(c.req.query("q") ?? "", 10)),
  );
  api.get("/wissen/:slug", (c) => c.json(s.knowledge.get(c.req.param("slug"))));
  // Neue Notiz direkt anlegen (gleicher Titel ergänzt die bestehende)
  api.post("/wissen", async (c) => {
    const { title, topic, content } = await body(
      c,
      z.object({
        title: z.string().trim().min(1).max(80),
        topic: z.string().trim().min(1).max(40),
        content: z.string().trim().min(1).max(20000),
      }),
    );
    const r = s.knowledge.remember({ title, topic, content, mode: "ergaenzen" });
    return c.json(r.note, r.created ? 201 : 200);
  });
  // Direkte Korrektur durch Tom: ersetzt den Text (nicht im KI-Protokoll)
  api.patch("/wissen/:slug", async (c) => {
    const { content, topic } = await body(
      c,
      z.object({
        content: z.string().trim().min(1).max(20000),
        topic: z.string().trim().min(1).max(40).optional(),
      }),
    );
    const note = s.knowledge.get(c.req.param("slug"));
    return c.json(
      s.knowledge.remember({
        title: note.title,
        topic: topic ?? note.topic,
        content,
        mode: "ersetzen",
      }).note,
    );
  });
  api.post("/wissen/:slug/papierkorb", (c) => {
    s.knowledge.moveToTrash(c.req.param("slug"));
    return c.body(null, 204);
  });
  api.post("/wissen/:slug/wiederherstellen", (c) => {
    s.knowledge.restoreFromTrash(c.req.param("slug"));
    return c.body(null, 204);
  });

  // ---------- Aktivität ----------
  api.get("/aktivitaet", (c) => c.json(s.activity.list()));
  api.post("/aktivitaet/:id/rueckgaengig", (c) => {
    s.activity.undo(c.req.param("id"));
    return c.body(null, 204);
  });
  api.post("/aktivitaet/:id/wiederherstellen", (c) => {
    s.activity.redo(c.req.param("id"));
    return c.body(null, 204);
  });

  // ---------- Einrichtung ----------
  api.get("/verbrauch", (c) => c.json(usageSummary(db, s.timeZone)));
  // Tatsächliche Kosten und Guthaben laut OpenRouter (nur lesend, kurz zwischengespeichert)
  api.get("/verbrauch/openrouter", async (c) =>
    c.json(await s.openrouter.info(c.req.query("neu") === "1")),
  );

  // Regeln von Tom (nur Ansicht; geändert wird im Chat)
  api.get("/regeln", (c) => c.json(s.rules.list()));

  // ---------- Einstellungen ----------
  // Aktionen, deren Freigabe-Stufe einstellbar ist (Lesen nie; Geld ist gar nicht aufgeführt)
  api.get("/werkzeuge", (c) =>
    c.json(
      (Object.keys(TOOL_CATEGORIES) as ToolName[])
        .filter((name) => TOOL_CATEGORIES[name] !== "lesen")
        .map((name) => ({ name, label: TOOL_LABELS[name], category: TOOL_CATEGORIES[name] })),
    ),
  );
  // Absender für Briefe (eigene Route wie bei den Dokument-Einstellungen)
  api.get("/einstellungen/brief", (c) => c.json(getSetting(db, "letter")));
  api.put("/einstellungen/brief", async (c) =>
    c.json(setSetting(db, "letter", await body(c, settingSchemas.letter))),
  );
  api.get("/einstellungen", (c) =>
    c.json({
      assistant: getSetting(db, "assistant"),
      approvals: getSetting(db, "approvals"),
    }),
  );
  api.patch("/einstellungen", async (c) => {
    const patch = await body(
      c,
      z.object({
        assistant: z
          .object({
            name: settingSchemas.assistant.shape.name,
            tone: settingSchemas.assistant.shape.tone,
            voice: z
              .object({ sendDirect: z.boolean().optional(), markUncertain: z.boolean().optional() })
              .optional(),
          })
          .optional(),
        approvals: settingSchemas.approvals.optional(),
        home: z
          .object({
            reorder: z.enum(["off", "suggest", "auto"]).optional(),
            usageSignals: z.boolean().optional(),
          })
          .optional(),
      }),
    );
    if (patch.home) setSetting(db, "home", { ...getSetting(db, "home"), ...patch.home });
    if (patch.assistant) {
      // Die Sprach-Schalter bleiben, wenn nur Name und Tonfall gespeichert werden
      const cur = getSetting(db, "assistant");
      setSetting(db, "assistant", {
        name: patch.assistant.name,
        tone: patch.assistant.tone,
        voice: { ...cur.voice, ...patch.assistant.voice },
      });
    }
    if (patch.approvals) {
      const unknown = Object.keys(patch.approvals.tools).filter((n) => !(n in TOOL_CATEGORIES));
      if (unknown.length > 0) throw new AppError(400, `Unbekannte Aktion: ${unknown.join(", ")}`);
      setSetting(db, "approvals", patch.approvals);
    }
    return c.json({
      assistant: getSetting(db, "assistant"),
      approvals: getSetting(db, "approvals"),
    });
  });

  essenRoutes(api, s);
  listenRoutes(api, s);
  teilenRoutes(api, s);

  return api;
}
