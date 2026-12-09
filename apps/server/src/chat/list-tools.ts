import { tool } from "ai";
import { z } from "zod";
import type { Change } from "../modules/activity.js";
import type { ListItem } from "../modules/lists.js";
import type { ToolContext, ToolName } from "./tools.js";

type Log = (name: ToolName, input: unknown, summary: string, changes: Change[]) => string | null;

const shortItem = (i: ListItem) => ({ id: i.id, text: i.text, erledigt: Boolean(i.doneAt) });

/** Werkzeuge für eigene Listen und Notizen. Todos und Einkauf haben eigene Werkzeuge. */
export function buildListTools(ctx: ToolContext, log: Log) {
  const { services: s } = ctx;

  return {
    listen_auflisten: tool({
      description:
        "Listet die eigenen Listen (z. B. Packliste, Geschenkideen) mit ID und Zahl offener/erledigter Einträge. Mit listeId zusätzlich die Einträge dieser Liste.",
      inputSchema: z.object({ listeId: z.string().optional() }),
      execute: async ({ listeId }) => {
        if (listeId) {
          const l = s.lists.get(listeId);
          return { id: l.id, name: l.name, eintraege: s.lists.items(l.id).map(shortItem) };
        }
        return s.lists
          .all()
          .map((l) => ({ id: l.id, name: l.name, offen: l.open, erledigt: l.done }));
      },
    }),

    liste_anlegen: tool({
      description:
        "Legt eine eigene Liste an, optional gleich mit Einträgen. Nicht für Todos (todo_anlegen) oder Einkauf (einkauf_hinzufuegen). Gibt es schon eine Liste mit dem Namen, erst fragen.",
      inputSchema: z.object({
        name: z.string().min(1).max(100),
        eintraege: z.array(z.string().min(1).max(300)).max(100).optional(),
      }),
      execute: async (i) => {
        if (s.lists.findByName(i.name)) {
          return { fehler: `Es gibt schon eine Liste „${i.name}“. Frag Tom, ob er sie meint.` };
        }
        const r = s.lists.create(i.name, i.eintraege ?? []);
        log("liste_anlegen", i, `Liste angelegt: ${r.list.name}`, r.changes);
        return { id: r.list.id, name: r.list.name, eintraege: s.lists.items(r.list.id).length };
      },
    }),

    liste_umbenennen: tool({
      description: "Benennt eine eigene Liste um.",
      inputSchema: z.object({ id: z.string(), name: z.string().min(1).max(100) }),
      execute: async (i) => {
        const old = s.lists.get(i.id).name;
        const r = s.lists.rename(i.id, i.name);
        log("liste_umbenennen", i, `Liste umbenannt: ${old} → ${r.list.name}`, r.changes);
        return { id: r.list.id, name: r.list.name };
      },
    }),

    liste_loeschen: tool({
      description: "Löscht eine eigene Liste mit allen Einträgen. Nur auf ausdrücklichen Wunsch.",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const name = s.lists.get(id).name;
        const r = s.lists.remove(id);
        log("liste_loeschen", { id }, `Liste gelöscht: ${name}`, r.changes);
        return { geloescht: name };
      },
    }),

    listeneintrag_anlegen: tool({
      description: "Fügt einer eigenen Liste Einträge hinzu (ID aus listen_auflisten).",
      inputSchema: z.object({
        listeId: z.string(),
        eintraege: z.array(z.string().min(1).max(300)).min(1).max(100),
      }),
      execute: async (i) => {
        const name = s.lists.get(i.listeId).name;
        const r = s.lists.addItems(i.listeId, i.eintraege);
        log(
          "listeneintrag_anlegen",
          i,
          `${r.items.length} Eintrag/Einträge in „${name}“`,
          r.changes,
        );
        return { liste: name, angelegt: r.items.map(shortItem) };
      },
    }),

    listeneintrag_abhaken: tool({
      description:
        "Hakt einen Eintrag einer eigenen Liste ab (oder mit erledigt=false wieder auf).",
      inputSchema: z.object({ id: z.string(), erledigt: z.boolean().optional() }),
      execute: async ({ id, erledigt }) => {
        const r = s.lists.setDone(id, erledigt ?? true);
        log(
          "listeneintrag_abhaken",
          { id, erledigt },
          `${r.item.doneAt ? "Abgehakt" : "Wieder offen"}: ${r.item.text}`,
          r.changes,
        );
        return shortItem(r.item);
      },
    }),

    listeneintrag_loeschen: tool({
      description: "Entfernt einen Eintrag aus einer eigenen Liste.",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const text = s.lists.getItem(id).text;
        const r = s.lists.removeItem(id);
        log("listeneintrag_loeschen", { id }, `Eintrag entfernt: ${text}`, r.changes);
        return { entfernt: text };
      },
    }),

    notizen_auflisten: tool({
      description:
        "Listet die sichtbaren Notizen (Titel, ID, Anfang des Texts). Das ist nicht das Gedächtnis (wissen_suchen).",
      inputSchema: z.object({ suche: z.string().max(200).optional() }),
      execute: async ({ suche }) => {
        const q = suche?.trim().toLocaleLowerCase("de");
        return s.notes
          .all()
          .filter(
            (n) =>
              !q ||
              n.title.toLocaleLowerCase("de").includes(q) ||
              n.body.toLocaleLowerCase("de").includes(q),
          )
          .slice(0, 50)
          .map((n) => ({ id: n.id, titel: n.title, anfang: n.body.slice(0, 200) }));
      },
    }),

    notiz_anlegen: tool({
      description:
        "Legt eine sichtbare Notiz an (Titel + Text), wenn Tom ausdrücklich eine Notiz will. Fakten, die du dir merken sollst, gehören ins Gedächtnis (wissen_merken).",
      inputSchema: z.object({
        titel: z.string().min(1).max(200),
        text: z.string().max(20_000).optional(),
      }),
      execute: async (i) => {
        const r = s.notes.create(i.titel, i.text ?? "");
        log("notiz_anlegen", i, `Notiz angelegt: ${r.note.title}`, r.changes);
        return { id: r.note.id, titel: r.note.title };
      },
    }),

    notiz_aendern: tool({
      description:
        "Ändert Titel oder Text einer Notiz. Text ersetzt den bisherigen; zum Ergänzen den alten Text mitschicken.",
      inputSchema: z.object({
        id: z.string(),
        titel: z.string().min(1).max(200).optional(),
        text: z.string().max(20_000).optional(),
      }),
      execute: async (i) => {
        const r = s.notes.update(i.id, { title: i.titel, body: i.text });
        log("notiz_aendern", i, `Notiz geändert: ${r.note.title}`, r.changes);
        return { id: r.note.id, titel: r.note.title };
      },
    }),

    notiz_loeschen: tool({
      description: "Löscht eine Notiz. Nur auf ausdrücklichen Wunsch.",
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }) => {
        const title = s.notes.get(id).title;
        const r = s.notes.remove(id);
        log("notiz_loeschen", { id }, `Notiz gelöscht: ${title}`, r.changes);
        return { geloescht: title };
      },
    }),
  };
}
