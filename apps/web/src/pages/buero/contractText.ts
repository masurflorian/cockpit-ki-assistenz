import type { Contract } from "@cockpit/shared";
import { dmy } from "./docFiles";

/** „12,99 €“, ganze Beträge ohne Nachkommastellen („116 €“) */
export const euro = (cents: number) =>
  (cents / 100).toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });

export const contractName = (c: Pick<Contract, "provider" | "title">) =>
  c.title ? `${c.provider} ${c.title}` : c.provider;

export function costLabel(c: Pick<Contract, "costCents" | "costInterval" | "monthlyCents">) {
  if (c.costCents == null) return null;
  if (c.costInterval === "jahr")
    return `${euro(c.costCents)} im Jahr${c.monthlyCents != null ? ` (${euro(c.monthlyCents)} im Monat)` : ""}`;
  if (c.costInterval === "einmalig") return `einmalig ${euro(c.costCents)}`;
  return `${euro(c.costCents)} im Monat`;
}

const months = (n: number) => (n === 1 ? "1 Monat" : `${n} Monate`);

export function noticeLabel(c: Pick<Contract, "noticeValue" | "noticeUnit">) {
  if (c.noticeValue == null || !c.noticeUnit) return null;
  const n = c.noticeValue;
  if (c.noticeUnit === "tage") return n === 1 ? "1 Tag" : `${n} Tage`;
  if (c.noticeUnit === "wochen") return n === 1 ? "1 Woche" : `${n} Wochen`;
  return months(n);
}

/** „bis 31.03.2027, verlängert sich um 12 Monate“; ohne bekanntes Ende Laufzeit ab Beginn oder „seit …“ */
export function termLabel(
  c: Pick<Contract, "startDate" | "termMonths" | "endsOn" | "renewMonths">,
) {
  const parts: string[] = [];
  if (c.endsOn) parts.push(`bis ${dmy(c.endsOn)}`);
  else if (c.termMonths)
    parts.push(`${months(c.termMonths)}${c.startDate ? ` ab ${dmy(c.startDate)}` : ""}`);
  else if (c.startDate) parts.push(`seit ${dmy(c.startDate)}`);
  if (c.renewMonths) parts.push(`verlängert sich um ${months(c.renewMonths)}`);
  return parts.length ? parts.join(", ") : "unbefristet";
}

/** Tage bis zu einem Datum (heute = 0) */
export const daysUntil = (iso: string, today: string) =>
  Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);

/** Fristen so nah, dass sie in der Liste und im Detail warnen */
export const SOON_DAYS = 30;
/** So lange nach einer verpassten Frist (Vertrag hat sich verlängert) steht „Frist verpasst“ da */
export const MISSED_DAYS = 14;

export function deadlineState(c: Contract, today: string) {
  if (c.status !== "laeuft") return null;
  if (c.missedCancelBy) {
    const ago = -daysUntil(c.missedCancelBy, today);
    if (ago > 0 && ago <= MISSED_DAYS) return { kind: "verpasst" as const, days: ago };
  }
  if (!c.cancelBy) return null;
  const days = daysUntil(c.cancelBy, today);
  return days >= 0 && days <= SOON_DAYS ? { kind: "bald" as const, days } : null;
}

export function listSub(c: Contract) {
  if (c.status === "gekuendigt") return "gekündigt";
  if (c.status === "beendet") return "beendet";
  return costLabel(c) ?? "Kosten nicht hinterlegt";
}

/** Laufende Verträge: Summe im Monat (Jahresbeträge umgerechnet, einmalige nicht) */
export const monthlySum = (list: Contract[]) =>
  list.reduce((sum, c) => sum + (c.status === "laeuft" ? (c.monthlyCents ?? 0) : 0), 0);
