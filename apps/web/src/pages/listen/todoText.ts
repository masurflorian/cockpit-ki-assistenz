import type { Todo } from "@cockpit/shared";
import { repeatLabel } from "../../repeat";
import { addDays, shortWeekday } from "../essen/dates";

const dm = (iso: string) => `${Number(iso.slice(8))}.${Number(iso.slice(5, 7))}.`;

/** Fälligkeit kurz wie im Prototyp: „Heute“, „Morgen“, „Fr“, „30.11.“, „seit 12.11.“ */
export function dueLabel(due: string | null, today: string): string {
  if (!due) return "";
  if (due < today) return `seit ${dm(due)}`;
  if (due === today) return "Heute";
  if (due === addDays(today, 1)) return "Morgen";
  if (due <= addDays(today, 6)) return shortWeekday(due);
  return due.slice(0, 4) === today.slice(0, 4) ? dm(due) : `${dm(due)}${due.slice(0, 4)}`;
}

/** Frist-Farbe: überfällig, heute, oder eine Vertragsfrist in den nächsten 14 Tagen */
export function dueWarn(t: Pick<Todo, "dueDate" | "source" | "doneAt">, today: string): boolean {
  if (t.doneAt || !t.dueDate) return false;
  if (t.dueDate <= today) return true;
  return t.source === "vertrag" && t.dueDate <= addDays(today, 14);
}

/** Unterzeile eines Todos: Wiederholung und Herkunft */
export function todoSub(t: Todo): string {
  const parts = [repeatLabel(t.recurrence, t.dueDate)];
  if (t.source === "vertrag") parts.push("aus Vertrag");
  return parts.filter(Boolean).join(" · ");
}

export { repeatLabel };
