import type { ToolApprovalStatus } from "ai";
import type { ToolCategory } from "../modules/activity.js";
import type { SettingValue } from "../settings.js";

const locked = (toolName: string): ToolApprovalStatus => ({
  type: "denied",
  reason: `Tom hat „${toolName}“ in den Freigaben auf „Nie“ gestellt.`,
});

/**
 * Entscheidet pro Tool-Aufruf, ob er sofort laufen darf, eine Bestätigung braucht oder verboten ist.
 * Fail-closed: unbekannte Tools werden abgelehnt, Geld ist nie erlaubt.
 */
export function decideApproval(
  toolName: string,
  categories: Record<string, ToolCategory>,
  approvals: SettingValue<"approvals">,
): ToolApprovalStatus {
  const category = categories[toolName];
  switch (category) {
    case "lesen":
      return "not-applicable";
    case "intern":
      // Standard: sofort. Tom darf einzelne Tools nur strenger stellen („bestaetigen“ oder „gesperrt“).
      if (approvals.tools[toolName] === "gesperrt") return locked(toolName);
      return approvals.tools[toolName] === "bestaetigen"
        ? { type: "user-approval", reason: category }
        : "not-applicable";
    case "struktur": {
      const level = approvals.tools[toolName] ?? approvals.struktur;
      if (level === "gesperrt") return locked(toolName);
      return level === "automatisch"
        ? "not-applicable"
        : { type: "user-approval", reason: category };
    }
    case "destruktiv":
    case "aussenwirkung": {
      const level = approvals.tools[toolName] ?? approvals[category];
      if (level === "gesperrt") return locked(toolName);
      return level === "automatisch"
        ? "not-applicable"
        : { type: "user-approval", reason: category };
    }
    case "geld":
      return { type: "denied", reason: "Aktionen mit Geld sind grundsätzlich gesperrt." };
    default:
      return { type: "denied", reason: `Unbekannte Aktion: ${toolName}` };
  }
}

/** Wie die Aktion im Protokoll vermerkt wird. */
export function approvalLabel(status: ToolApprovalStatus): string {
  const type = typeof status === "object" ? status.type : status;
  return type === "user-approval" ? "bestaetigt" : "automatisch";
}

/** Werkzeuge, deren Ergebnisse fremden Text enthalten (Mails, Dokumente, Internet). */
export const MAIL_TOOLS = new Set([
  "mails_suchen",
  "mail_lesen",
  "dokument_lesen",
  "nachrichten_lesen",
  "geteiltes_lesen",
  "recherche_ergebnis",
]);

/**
 * Auch nach gelesenem Mailtext bleiben diese ändernden Aktionen, die nicht gefahrlos sind, freigabepflichtig:
 * Regeln (wirken wie Anweisungen) und Gmail-Entwürfe (verlassen die App). Todos, Termine, Notizen und
 * Einkauf laufen weiter ohne Rückfrage; sie sind rückgängig zu machen und enthalten keine Anweisungen.
 */
export const MAIL_SENSITIVE = new Set([
  "regel_merken",
  "mail_entwurf_anlegen",
  "absender_einstufen",
  "wissen_merken",
  "erinnerung_anlegen",
]);

/**
 * Schutz vor eingeschleusten Anweisungen: Hat die Assistentin in diesem Gespräch Mailtext gesehen,
 * brauchen Löschen, Aktionen nach außen und die oben genannten sensiblen Aktionen deine Freigabe.
 * Alles andere läuft wie gewohnt. Lesen bleibt frei, gesperrte Aktionen bleiben gesperrt.
 */
export function withMailTaint(
  status: ToolApprovalStatus,
  category: ToolCategory | undefined,
  tainted: boolean,
  toolName?: string,
): ToolApprovalStatus {
  if (!tainted || status !== "not-applicable") return status;
  const sensitive =
    category === "destruktiv" ||
    category === "aussenwirkung" ||
    category === "struktur" ||
    (category === "intern" && toolName !== undefined && MAIL_SENSITIVE.has(toolName));
  return sensitive ? { type: "user-approval", reason: "mail" } : status;
}
