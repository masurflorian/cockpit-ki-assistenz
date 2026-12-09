import type { MailAccount } from "@cockpit/shared";

/** Anzeigename aus dem From-Kopf: „Name <adresse>“ → Name, sonst die Adresse */
export function senderName(from: string): string {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  if (!m) return from.trim() || "Unbekannt";
  return (m[1] ?? "").trim() || (m[2] ?? "").trim();
}

/** Zeit in der Liste: heute nur Uhrzeit, gestern „gestern“, sonst Datum */
export function mailWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => x.toLocaleDateString("sv-SE");
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (day(d) === day(now)) return `heute, ${time}`;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (day(d) === day(y)) return `gestern, ${time}`;
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Farbe des Postfachs aus den Tokens */
export const accColor = (a: Pick<MailAccount, "color"> | undefined) =>
  `var(--acc-${a?.color ?? "gmail"})`;
