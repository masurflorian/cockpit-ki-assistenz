# Cockpit

**Persönliche KI-Assistent:in für den Alltag: Mails, Dokumente, Verträge, Termine und Listen. Selbst gehostet, iPhone-first.**

Cockpit ist eine Web-App (PWA), die auf einem eigenen Server zu Hause läuft. Im Mittelpunkt steht die Assistent:in „Frieda“. Mit ihr spricht man per Text oder Sprachnachricht, und sie erledigt Aufgaben über klar definierte Werkzeuge: Termine anlegen, Mails zusammenfassen, Dokumente ablegen, Vertragsfristen berechnen, Einkauf planen.

> Entwickelt als Einzelperson mit KI-gestützter Entwicklung (Claude Code). Architektur, Sicherheitskonzept und Produktentscheidungen stammen von mir. Den Code habe ich mit der KI zusammen geschrieben, geprüft und getestet.

---

## Was die App kann

| Bereich              | Funktionen                                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chat mit Frieda**  | Text und Sprachnachrichten. Sie nutzt Werkzeuge statt nur zu antworten und merkt sich Fakten (Personen, Geburtstage, Dienstleister). Eigene Regeln legt man im Gespräch fest („Arzttermine immer mit Erinnerung am Vortag“). |
| **Mails (Gmail)**    | Lesen, suchen, zusammenfassen, Wichtiges hervorheben, Antwortentwürfe anlegen, Postfach aufräumen (archivieren). **Senden ist ausgeschlossen.**                                                                              |
| **Dokumente**        | Upload oder Scan mit der Kamera (Zuschneiden, Drehen, Schwarzweiß) wird zu einem PDF. Texterkennung (OCR) bei Scans, automatische Benennung nach festem Schema, Hinweis auf Dubletten.                                       |
| **Verträge**         | Laufzeiten und Kündigungsfristen werden **berechnet, nie geraten** und automatisch zu Todo und Kalendertermin. Kündigungsschreiben als PDF.                                                                                  |
| **Kalender**         | Eigener Kalender mit Wiederholungen, einseitiger Abgleich zu Google Kalender, weitere Google-Kalender nur lesend.                                                                                                            |
| **Listen und Essen** | Todos, Einkauf, Notizen, eigene Listen, Kochbuch, Wochenplan, Einkaufsliste aus geplanten Rezepten.                                                                                                                          |
| **Alltag**           | Tagesbriefing, Wochenrückblick, Push-Benachrichtigungen, Nachrichten (tagesschau), Internetrecherche nach Freigabe.                                                                                                          |
| **Transparenz**      | Jede KI-Aktion steht in einem Protokoll und lässt sich **rückgängig machen**. Kosten pro Anfrage sind sichtbar.                                                                                                              |

## Sicherheit und Datenschutz bei KI

Das war mir beim Bau am wichtigsten. Eine Assistent:in, die Mails und Verträge liest, darf nicht manipulierbar sein und keine Daten verstreuen.

- **Freigabe-Stufen pro Aktion:** Lesen ist frei, interne Änderungen laufen sofort, Löschen und Aktionen nach außen brauchen eine Bestätigung. Geld bewegen ist gesperrt. Nicht registrierte Werkzeuge werden abgelehnt.
- **Schutz vor Prompt-Injection:** Mails, Dokumente und Webseiten gelten als fremder Text. Hat Frieda in einem Gespräch eine Mail gelesen, brauchen heikle Aktionen für den Rest des Gesprächs eine Freigabe. So kann eine präparierte Mail keine Regeln ändern oder Entwürfe verschicken lassen.
- **Datensparsamkeit:** Zum Benennen von Dokumenten geht nur der **geschwärzte** Anfang an das Sprachmodell (IBAN und lange Nummern werden entfernt). Den Dateinamen baut der Code, nicht das Modell, und jede Angabe wird gegen den Originaltext geprüft.
- **Modellzugriff über OpenRouter mit Zero Data Retention** (der Anbieter speichert nichts) und ohne Training auf den Daten. Spracherkennung und Suche laufen **lokal**.
- **Privat-Sperre:** Markierte Dokumente oder Mails liest die KI nie.
- **Zugriff nur über das private Netz** (Tailscale), verschlüsselte Festplatte, nächtliche verschlüsselte Backups.

## Technik

```
apps/web        React + Vite, PWA (iPhone-Home-Bildschirm), Service Worker für Push
apps/server     Node.js + TypeScript, Hono (REST-API), Drizzle ORM + SQLite
packages/shared gemeinsame Datentypen (Zod-Schemas) für Server und Oberfläche
stt             lokale Spracherkennung (Python, NVIDIA Parakeet über ONNX, CPU)
deploy          Skripte für den Server (Ubuntu, Docker, Tailscale, Verschlüsselung, Backup)
```

- **KI:** Vercel AI SDK mit OpenRouter (Mistral u. a.) und Werkzeug-Aufrufen (Tool Calling). Lokal laufen über Ollama `bge-m3` für die Bedeutungssuche und ein kleines Qwen-Modell.
- **Suche im Wissen:** Volltext (SQLite FTS5) kombiniert mit Vektorsuche (sqlite-vec).
- **Dokumente:** PDF-Textebene, bei Bedarf OCR mit Tesseract.
- **Schnittstellen:** Google Kalender und Gmail (OAuth, Tokens verschlüsselt gespeichert), Web Push, tagesschau-API.
- **Betrieb:** Docker Compose auf einem alten Laptop mit GPU, Erreichbarkeit über `tailscale serve` (HTTPS).

## Qualität

- **Über 700 automatische Tests** (Vitest): Server-Logik mit simuliertem Sprachmodell und nachgebautem Google, Oberfläche mit Testing Library. Es wird nie ein echtes Modell oder ein echtes Postfach getestet.
- **CI über GitHub Actions:** Lint, Typprüfung, Tests und Build bei jedem Push.
- Datenbank-Migrationen mit automatischem Backup vorher.

## Lokal starten

Voraussetzungen: Node 24 (`.nvmrc`), pnpm.

```bash
pnpm install
cp .env.example .env        # OpenRouter-Schlüssel eintragen
pnpm dev:server             # API auf Port 3000
pnpm dev:web                # Oberfläche auf Port 5173
pnpm test                   # Tests
```

Google-Anbindung: siehe [docs/google-einrichten.md](docs/google-einrichten.md). Server-Einrichtung: Skripte in [deploy/scripts](deploy/scripts).

## Hinweis

Cockpit ist ein privates Projekt für eine Person, kein fertiges Produkt. Dieses Repository ist eine bereinigte Fassung: persönliche Daten und die Entwicklungsgeschichte sind entfernt, Namen in Tests und Texten durch Platzhalter ersetzt („Tom Muster“).
