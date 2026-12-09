import type { MailAccount, MailItem, MailProposal } from "@cockpit/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { ChatActionsContext } from "../../context";
import { mockApi } from "../../test/api-mock";
import { Postfaecher } from "../ich/Postfaecher";
import { Mail } from "./Mail";
import { Mails } from "./Mails";
import { senderName } from "./mailText";

// Nur erfundene Postfächer und Mails
const account = (o: Partial<MailAccount> = {}): MailAccount => ({
  id: "g",
  kind: "gmail",
  name: "Gmail",
  color: "gmail",
  address: "test@example.com",
  include: true,
  access: "lesen",
  connected: true,
  unread: 1,
  lastFetchAt: "2026-11-18T08:00:00Z",
  lastError: null,
  ...o,
});
const item = (o: Partial<MailItem> = {}): MailItem => ({
  id: "m1",
  accountId: "g",
  externalId: "gm1",
  from: '"Erfundene Stadtwerke" <info@stadtwerke.example>',
  subject: "Ihre Abrechnung",
  date: "2026-11-17T09:00:00Z",
  read: false,
  aiState: "offen",
  summary: null,
  important: null,
  reason: null,
  importantBy: null,
  ...o,
});

const proposal = (o: Partial<MailProposal> = {}): MailProposal => ({
  id: "p1",
  mailId: "m1",
  kind: "frist",
  title: "Abrechnung bezahlen",
  date: "2026-11-30",
  time: null,
  quote: "bis 30.11.",
  label: "Frist „Abrechnung bezahlen“ bis Mo 30.11.: Todo und ganztägigen Termin eintragen?",
  status: "offen",
  result: null,
  ...o,
});

describe("Mail-Hilfen", () => {
  it("Absendername aus dem Kopf", () => {
    expect(senderName('"Erfundene Stadtwerke" <info@stadtwerke.example>')).toBe(
      "Erfundene Stadtwerke",
    );
    expect(senderName("<nur@adresse.example>")).toBe("nur@adresse.example");
    expect(senderName("plain@adresse.example")).toBe("plain@adresse.example");
  });
});

describe("Büro › Mails", () => {
  it("ruft beim Öffnen ab, zeigt ungelesene je Postfach und den Verlauf", async () => {
    const api = mockApi({
      "GET /api/postfaecher": [account()],
      "GET /api/mails": [
        item({ summary: "Abrechnung liegt bei.", important: true, aiState: "fertig" }),
        item({ id: "m2", externalId: "gm2", read: true, subject: "Alt" }),
      ],
      "POST /api/mails/abrufen": { neu: 0 },
      "GET /api/mail-vorschlaege": [],
      "GET /api/mails/heute": [],
    });
    render(<Mails />);
    expect(await screen.findAllByText("Erfundene Stadtwerke", { selector: ".ell" })).toHaveLength(
      2,
    );
    expect(screen.getByRole("button", { name: "Alle · 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Gmail · 1" })).toBeInTheDocument();
    expect(screen.getAllByLabelText("ungelesen")).toHaveLength(1);
    expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "/mail/m1");
    expect(api.sent("POST", "/api/mails/abrufen")).toHaveLength(1);
    expect(screen.getByText(/Abrechnung liegt bei\./)).toBeInTheDocument();
    expect(screen.getByText("Wichtig")).toBeInTheDocument();
  });

  it("ohne Postfach: Hinweis auf Google", async () => {
    mockApi({
      "GET /api/postfaecher": [],
      "GET /api/mails": [],
      "POST /api/mails/abrufen": { neu: 0 },
      "GET /api/mail-vorschlaege": [],
      "GET /api/mails/heute": [],
    });
    render(<Mails />);
    expect(await screen.findByText("Kein Postfach verbunden")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Google verbinden" })).toHaveAttribute(
      "href",
      "/ich/google",
    );
  });
});

describe("Büro › Mails: Tageszusammenfassung und Aufräumen", () => {
  it("zeigt „Heute im Postfach“ und archiviert die gewählten Gruppen nach Vorschau", async () => {
    const api = mockApi({
      "GET /api/postfaecher": [account()],
      "GET /api/mails": [],
      "POST /api/mails/abrufen": { neu: 0 },
      "GET /api/mail-vorschlaege": [],
      "GET /api/mails/heute": [
        {
          accountId: "g",
          name: "Gmail",
          color: "gmail",
          count: 3,
          important: 1,
          text: "Eine Rechnung der Stadtwerke, dazu zwei Newsletter.",
          by: "modell",
        },
      ],
      "GET /api/postfaecher/g/aufraeumen": {
        accountId: "g",
        canArchive: true,
        token: "tok",
        groups: [
          {
            key: "werbung",
            label: "Werbung",
            hint: "Älter als 7 Tage",
            count: 12,
            capped: false,
            checked: true,
          },
          {
            key: "alt",
            label: "Alte gelesene Mails",
            hint: "Älter als ein Jahr",
            count: 40,
            capped: false,
            checked: false,
          },
        ],
        unsubscribe: [{ sender: "Erfundener Shop", url: "https://shop.example/ab", count: 2 }],
      },
      "POST /api/postfaecher/g/aufraeumen": { archived: 12, logId: "l1" },
    });
    render(<Mails />);
    expect(await screen.findByText(/Eine Rechnung der Stadtwerke/)).toBeInTheDocument();
    expect(screen.getByText("Von der KI aus den Mails geschrieben")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Postfach aufräumen" }));
    const go = await screen.findByRole("button", { name: "12 Mails archivieren" });
    expect(screen.getByRole("link", { name: /Erfundener Shop/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByText(/Nichts wird gelöscht/)).toBeInTheDocument();
    await userEvent.click(go);
    const sent = api.sent("POST", "/api/postfaecher/g/aufraeumen");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ token: "tok", groups: ["werbung"] });
  });

  it("ohne Recht: Hinweis „Google neu verbinden“ statt Knopf zum Archivieren", async () => {
    mockApi({
      "GET /api/postfaecher": [account()],
      "GET /api/mails": [],
      "POST /api/mails/abrufen": { neu: 0 },
      "GET /api/mail-vorschlaege": [],
      "GET /api/mails/heute": [],
      "GET /api/postfaecher/g/aufraeumen": {
        accountId: "g",
        canArchive: false,
        token: null,
        groups: [],
        unsubscribe: [],
      },
    });
    render(<Mails />);
    await userEvent.click(await screen.findByRole("button", { name: "Postfach aufräumen" }));
    expect(await screen.findByRole("link", { name: "Google neu verbinden" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /archivieren/ })).toBeNull();
  });
});

describe("Mail", () => {
  it("zeigt das Original, Antwort entwerfen schickt nur den Bezug ohne Mailtext", async () => {
    mockApi({
      "GET /api/postfaecher": [account()],
      "GET /api/mails/m1": {
        ...item({
          read: true,
          aiState: "fertig",
          summary: "Die erfundenen Stadtwerke schicken die Abrechnung.",
          important: true,
          reason: "Zahlung nötig",
          importantBy: "modell",
        }),
        to: "test@example.com",
        text: "Guten Tag,\n\nIhre erfundene Abrechnung liegt bei.",
        attachments: ["abrechnung.pdf"],
        truncated: false,
        proposals: [proposal()],
      },
    });
    const ask = vi.fn();
    render(
      <ChatActionsContext.Provider
        value={{ ask, open: () => undefined, pickDocument: () => undefined }}
      >
        <Router hook={memoryLocation({ path: "/mail/m1" }).hook}>
          <Route path="/mail/:id">
            <Mail />
          </Route>
        </Router>
      </ChatActionsContext.Provider>,
    );
    expect(await screen.findByText("Ihre erfundene Abrechnung liegt bei.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ihre Abrechnung" })).toBeInTheDocument();
    expect(screen.getByText("Anhänge: abrechnung.pdf")).toBeInTheDocument();
    const sum = screen.getByRole("region", { name: "Kurzfassung" });
    expect(sum).toHaveTextContent("Die erfundenen Stadtwerke schicken die Abrechnung.");
    expect(sum).toHaveTextContent("Mistral · fremder Text");
    expect(sum).toHaveTextContent("Wichtig, weil: Zahlung nötig");
    await userEvent.click(screen.getByRole("button", { name: "Antwort entwerfen lassen" }));
    const sent = ask.mock.calls[0]?.[0] as string;
    expect(sent).toContain("gm1");
    expect(sent).not.toContain("Abrechnung");
  });
});

describe("Ich › Postfächer", () => {
  it("Zugriff und Einbeziehen schicken die Änderung", async () => {
    const api = mockApi({
      "GET /api/postfaecher": [account()],
      "GET /api/absender": [{ id: "r", pattern: "werbung.example", verdict: "nie" }],
      "PATCH /api/postfaecher/g": account({ access: "kopf" }),
    });
    render(<Postfaecher />);
    expect(await screen.findByText("werbung.example")).toBeInTheDocument();
    expect(screen.getByText("nie wichtig")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Nur Absender" }));
    expect(api.sent("PATCH", "/api/postfaecher/g")[0]?.body).toEqual({ access: "kopf" });
    await userEvent.click(screen.getByRole("switch", { name: "Gmail einbeziehen" }));
    expect(api.sent("PATCH", "/api/postfaecher/g")[1]?.body).toEqual({ include: false });
  });
});

describe("Vorschläge aus Mails", () => {
  it("oben im Mails-Reiter, Ja trägt ein", async () => {
    const api = mockApi({
      "GET /api/postfaecher": [account()],
      "GET /api/mails": [item()],
      "POST /api/mails/abrufen": { neu: 0 },
      "GET /api/mail-vorschlaege": [
        {
          ...proposal(),
          from: '"Erfundene Stadtwerke" <info@stadtwerke.example>',
          subject: "Ihre Abrechnung",
        },
      ],
      "POST /api/mail-vorschlaege/p1/ja": proposal({ status: "ja", result: { logId: "l1" } }),
    });
    render(<Mails />);
    expect(await screen.findByText("Vorschläge aus Mails")).toBeInTheDocument();
    expect(screen.getByText("aus der Mail: „bis 30.11.“")).toBeInTheDocument();
    expect(screen.getByText("Erfundene Stadtwerke · Ihre Abrechnung")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ja, eintragen" }));
    expect(api.sent("POST", "/api/mail-vorschlaege/p1/ja")).toHaveLength(1);
    expect(await screen.findByText("Eingetragen: Todo und ganztägiger Termin")).toBeInTheDocument();
  });
});
