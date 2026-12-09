# Cockpit · Design „Nachtglas mit Dock“

Verbindliche Gestaltung der Oberfläche.

- **Quelle der Wahrheit:** der klickbare Prototyp auf der Leinwand „Cockpit neu“, Artboards „Prototyp · klickbar“ (iPhone, 390 × 844) und „Prototyp · Desktop“ (1440 × 900). (Der Prototyp selbst ist nicht Teil dieses Repos.)
- **Werte:** nur über `tokens.css` in diesem Ordner. Alle Zahlen dort sind 1:1 aus dem Prototyp-CSS übernommen. Bei Abweichung zwischen dieser Datei und dem Prototyp gilt der Prototyp; dann diese Datei nachziehen.
- **Abnahme:** Jeder Bildschirm wird mit gleichen Testdaten neben dem Prototyp in 390 × 844 gescreenshottet und verglichen. Fertig ist er erst, wenn kein sichtbarer Unterschied bleibt.

## Grundsätze

- **Nur dunkel.** Kein Hellmodus. Hintergrund `--bg`, oben rechts ein warmer, stark unscharfer Lichtfleck (`--bg-glow`, 420 × 420, blur 90, top −140, right −160).
- **Glas statt Fläche.** Karten, Kacheln, Dock und Chat-Leiste sind „Glas“: `--glass-bg`, 1 px `--glass-line`, `backdrop-filter: blur(24px)`.
- **Ein Akzent: Ocker** `--accent`. Text auf Ocker immer `--on-accent`. Orange `--warn` nur für Fristen und „Wichtig“, Grün `--ok` nur für Bestätigtes, Rot `--danger` nur für Zähler-Badges und laufende Aufnahme.
- **Gefüllte Symbole** (24er-Raster, `fill="currentColor"`) für Themen und Zeilen; Linien-Symbole (Strich 1,8 bis 2,2, runde Enden) für Aktionen wie Plus, Suche, Pfeile, Mikrofon. Pfade stehen im Prototyp-Skript (`ic`).
- **Tippflächen mindestens 44 px**, Listenzeilen 56 px, Buttons und Eingaben 52 px.
- **Menüs höchstens zwei Ebenen.** Lange drücken (500 ms) auf fast allem öffnet „Mit Frieda besprechen“.
- **Texte:** Assistentin-Name nie fest einbauen (Einstellung). Leere Zustände kurz und trocken („Nichts geplant. Ein freier Tag.“, „Alles da. Die Liste ist leer.“).

## Schrift

Manrope, Gewichte 400 bis 800, **selbst gehostet** (der Prototyp lädt sie von Google Fonts; in der App nicht erlaubt). Gleiche Datei, gleiche Gewichte, sonst verschieben sich Abstände.

| Rolle | Größe / Gewicht | Verwendung |
|---|---|---|
| Titel | 26 / 800, −0,02 em | Kopfzeile jedes Themas (Desktop 30) |
| Titel lang | 19 / 800, einzeilig mit … | Detail-Kopfzeile mit langem Namen |
| Unterseiten-Titel | 21 bis 26 / 800 | Mail-Betreff, Termin, Rezept |
| Zeile | 17 / 400 | Listen, Eingaben, Chat |
| Fließtext | 16 / 400, Zeilenhöhe 1,55, `--ink-body` | Mailtext, Notizen |
| Meta | 14 / 400, `--ink-2` | Untertitel, Mengen, Zeiten |
| Abschnitt | 13 / 700, VERSAL, +0,06 em, `--ink-2` | „AKTUELL“, „ZUTATEN“ |
| Klein | 12 / 600 | Dock-Beschriftung, News-Meta |
| Kachelzahl | 22 / 800 | Home-Kacheln |
| Uhrzeit | 15 / 700, Ocker, `tabular-nums` | Terminzeilen |

## Aufbau iPhone (390 × 844)

- **Inhalt:** scrollt, Rand oben 54, seitlich 18, Abstand zwischen Blöcken 12. Endet 176 px über dem unteren Rand (Platz für Fuß). Keine Scrollleiste.
- **Kopfzeile** (min. 48): links runder Knopf „Ich“ (44, Glas, Personen-Symbol), Titel zentriert, rechts Aktion (Suche, Plus) oder gleich breiter Leerraum. Auf Unterseiten links „Zurück“-Pfeil statt „Ich“.
- **Fuß** (fest unten, Rand 0 12 26, Abstand 10):
  - **Chat-Leiste:** Glas, Radius 30, innen 6. Ocker-Kreis mit Initiale (44), Platzhaltertext (17, `--ink-2`), Plus (44, `--fill-4`), Mikrofon (44, Ocker). Antippen öffnet den Chat.
  - **Dock:** Glas, Radius 26, innen 4, fünf gleich breite Felder (60 hoch, Radius 20): Büro · Kalender · **Home** (Mitte, Symbol 32 statt 26) · Essen · Listen. Beschriftung 12/600. Aktiv: Fläche `--accent-tint-4`, Symbol Ocker mit Leuchten. Zähler-Badge rot (20 hoch) oben rechts am Symbol.
- **Wischen** links/rechts wechselt zwischen den Dock-Themen (ab 60 px und deutlich waagrecht). Der neue Inhalt gleitet 60 px seitlich herein und blendet in 0,28 s auf.

## Aufbau Desktop (ab 1000 px)

- Raster: **Seitenleiste 240 | Inhalt | Chat 380**, Hintergrund wie iPhone.
- **Seitenleiste:** oben „Ich“ (Initiale + „Einstellungen“), darunter die fünf Themen als Zeilen (48 hoch, Radius 16, Symbol 24, Zähler rechts als rotes Badge), aktiv wie im Dock. Suche unten.
- **Inhalt:** Rand 28 36 40, Titel 30. Meist zwei Spalten (Abstand 24). Regel: **Liste links, Detail rechts** (Mails, Verträge, Dokumente). Kalender als Monatsraster mit Terminnamen in den Zellen (Zelle min. 92), Tagesliste darunter.
- **Chat:** feste Spalte rechts (`--surface-chat-desk`), Kopf wie Chat-Sheet, Eingabe unten. Enter sendet, Shift+Enter neue Zeile.
- Detailtiefe bewusst gering: Desktop wird selten genutzt, Bausteine sind dieselben wie am iPhone.

## Bausteine

- **Glas-Karte** (`.card`): Radius 24, innen 2 16. Enthält Zeilen.
- **Zeile** (`.row`): min. 56, Abstand 12, Trennlinie `--line` (letzte ohne). Optional links: Zeilen-Symbol (36, Radius 12, `--accent-tint-3`, Symbol Ocker 20), rechts: Meta, Chevron (20, `--ink-3`), Ungelesen-Punkt (10, Ocker), Schloss (16).
- **Home-Zeitleiste:** Uhrzeit rechtsbündig (48 breit, 14/700), Linie 2 px `--glass-line`, Punkt 12 (aktiv Ocker), Inhalt als Glas-Blase (Radius 18). Vergangenes ohne Blase in `--ink-2`. „JETZT · 17:45“ als Ocker-Linie mit Beschriftung.
- **Home-Kacheln:** drei nebeneinander, Glas, Radius 22, min. 96 hoch: Symbol Ocker 22, Zahl 22/800, Beschriftung 13.
- **Hinweis „Aktuell“:** Glas-Zeile, Radius 18, farbiger Punkt 8 (Ocker / Orange / Postfachfarbe), Kopf 12/700 VERSAL, Text 16.
- **Vorschlagskarte** (`.approve`): `--accent-tint`, 1 px `--accent-line`, Radius 20, darin Text und zwei Buttons „Ja …“ / „Nein“ (46 hoch). Nach Antwort: grüner Text „Eingetragen …“ oder graues „Abgelehnt, nichts passiert.“
- **Buttons:** primär Ocker, Radius 26, 52 hoch, 16/800, volle Breite. Sekundär `--fill-5` mit Rahmen `--glass-line`. Warnaktion (Löschen) ohne Fläche, Text und Rahmen Orange. Deaktiviert 45 % Deckkraft.
- **Reiter** (`.tabs`): gleich breit, 46 hoch, Radius 15, Rahmen `--glass-line`; aktiv Ocker-Fläche. Bei Essen mit Symbol 18.
- **Segment** (Monat/Agenda): Fläche `--fill-3`, Rahmen, innen 4, Knöpfe 40 hoch Radius 12, aktiv `--fill-6`.
- **Filter-Chips** (`.fchip`): 40 hoch, Pill, waagrecht scrollend; aktiv Ocker. **Vorschlags-Chips** (`.chip`, „Oft gekauft“): 44 hoch, Plus in Ocker; gewählt grün getönt.
- **Eingabe + Hinzufügen:** Feld 52 hoch, Radius 18, `--fill-2`, Rahmen `--line-strong`, Fokus Ocker. Daneben Ocker-Quadrat 52 mit Plus.
- **Checkbox:** Kreis 30, Rand 2 `--ink-3`; abgehakt Ocker mit dunklem Haken. Tippfläche 44. Erledigter Text grau, durchgestrichen.
- **Erledigt-Kasten** (Einkauf): gestrichelter Rahmen, `--fill-1`, Kopf „Erledigt · n“ mit grünem Haken und „verschwindet nach 1 Stunde“.
- **Schalter:** 50 × 30, aus `--track`, an Ocker, Knopf 24 weiß, 0,2 s.
- **Schlüssel-Wert-Liste** (`.kv`): 52 hoch, links `--ink-2`, rechts rechtsbündig.
- **Warnkasten:** `--warn-tint`, Rahmen `--warn-line`, Text `--warn-ink`, Radius 18.
- **Monatsraster (iPhone):** 7 Spalten, Tag 46 hoch rund; heute hell gefüllt (`--ink` mit dunkler Zahl), gewählt Ocker-Ring 2 px, Termine als Ocker-Punkt 6. Tag antippen öffnet ein Popover mit den Terminen.
- **Dokumente:** Ordner als Zeilen mit zweifarbigem Ordnersymbol (38 × 31): normal Ocker, Sammelordner (Rechnungen, Steuer) türkis mit „sammelt automatisch“. Dateien mit PDF-Symbol (Papier hell, rotes Etikett), Name zweizeilig. Rasteransicht: Seitenvorschau 76 × 98 auf `--paper`.
- **Nachrichten:** Karte mit Farbfeld je Ressort (88 × 88, Radius 14, Ressortname 10/800), Titel 16/700 zweizeilig, Anreißer 14 zweizeilig, Merken-Knopf rechts.
- **Mail:** Kopf (Absender · Zeit · Postfach-Punkt), Betreff 21/800, Karte mit „KURZFASSUNG“ (+ Badge „Wichtig“ orange, „Wichtig, weil …“), Vorschlagskarten, dann „ORIGINAL“. Darunter Frist-Kasten, falls erkannt.

## Überlagerungen

- **Chat-Sheet:** von unten bis 46 px unter den oberen Rand, `--surface-sheet`, Radius oben 30, Griff 40 × 5. Kopf: Initiale, Name, „Kontext: <Thema>“, Verlauf, „Neu“ (Ocker-Pill), Einklappen. Blasen: eigene Ocker (Radius 22 22 6 22, max. 82 %), Frieda `--fill-4` (22 22 22 6, max. 86 %). Aktion erledigt: graue Zeile mit grünem Haken und „Rückgängig“ (Ocker, unterstrichen). Sprachnachrichten und Anhänge tragen in der eigenen Blase einen Chip (12/800 VERSAL, z. B. „SPRACHNACHRICHT“). Eingabe: rundes Feld 48 mit Ocker-Rand, Plus links, Mikrofon/Senden rechts.
- **Bottom-Sheet** (Auswahl, neues Dokument, Termin anlegen): `--surface-bsheet`, Radius oben 28, max. 640 hoch, Griff, Titel 19/800, Fuß mit Buttons.
- **Menü** (Plus, Neues Dokument): `--surface-pop`, Radius 22, 270 breit, Einträge 50 hoch mit Ocker-Linien-Symbol. Unter-Ebene mit Chevron.
- **Kontextmenü** (lange drücken): Karte über dem Fuß, Art in VERSAL, Name 18, „Mit Frieda besprechen“ / „Abbrechen“.
- **Toast:** oben, `--surface-pop`, Rahmen Ocker 45 %, 2,2 s sichtbar.
- **Abdunkeln:** `--scrim` hinter Sheets und Popover; Menüs ohne Abdunkeln (durchsichtige Fläche schließt beim Antippen).

## Bewegung

- Reiterwechsel per Wischen: 60 px seitlich + Einblenden, 0,28 s `ease-out`.
- Schalter 0,2 s. Mikrofon während Aufnahme rot mit pulsierendem Ring (1,2 s).
- `prefers-reduced-motion`: keine Gleit- und Pulsanimation.

## Noch nicht im Prototyp

Termin bearbeiten, Listen im Detail (über Abhaken hinaus), Einstellungsseiten im Einzelnen. Beim Bau aus den vorhandenen Bausteinen zusammensetzen und vorher kurz mit dem Nutzer abstimmen, statt frei zu gestalten.
