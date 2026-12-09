# Google einrichten (Kalender und Gmail)

Einmalig, ca. 20 Minuten. Nichts davon kostet Geld. Die Werte kommen **nur in die `.env`**, nie in den Chat oder ins Repo.

## 1. Projekt anlegen

1. Auf <https://console.cloud.google.com> mit deinem Google-Konto anmelden.
2. Oben auf die Projektauswahl → **Neues Projekt** → Name z. B. „Cockpit“ → Erstellen.

## 2. Schnittstellen aktivieren

Im Projekt: **APIs und Dienste → Bibliothek**, dann je suchen und **Aktivieren**:

- **Gmail API**
- **Google Calendar API**

## 3. Zustimmungsbildschirm

**APIs und Dienste → OAuth-Zustimmungsbildschirm** (bei neuen Konten heißt das „Google Auth Platform“):

1. Nutzertyp **Extern** → App-Name „Cockpit“, deine Mail als Support- und Kontakt-Adresse.
2. Berechtigungen (Scopes) hinzufügen:
   - `.../auth/gmail.readonly` (Mails lesen)
   - `.../auth/gmail.compose` (Entwürfe verwalten; die App sendet nie selbst)
   - `.../auth/calendar.readonly` (andere Kalender lesen)
   - `.../auth/calendar.app.created` (nur den Kalender „Cockpit“ verwalten)
   - `openid` und `email`
3. **Wichtig:** Den Status auf **„In Produktion“** stellen (Button „App veröffentlichen“). Im Testmodus laufen die Zugänge nach 7 Tagen ab. Die App bleibt unverifiziert, beim ersten Anmelden zeigt Google eine Warnung („Google hat diese App nicht überprüft“): **Erweitert → Weiter zu Cockpit**. Das ist bei einer App nur für dich normal.

## 4. OAuth-Client

**Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID → Webanwendung**:

- **Autorisierte Weiterleitungs-URIs** (beide eintragen, die zweite sobald der Server steht):
  - `http://localhost:5173/api/google/callback` (Entwicklung am Mac)
  - `https://<dein-server>.<tailnet>.ts.net/api/google/callback` (Betrieb)
- Danach zeigt Google **Client-ID** und **Clientschlüssel**.

## 5. In die `.env` eintragen

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=http://localhost:5173/api/google/callback   # auf dem Server: die ts.net-Adresse
COCKPIT_SECRET_KEY=...   # erzeugen mit: openssl rand -hex 32
```
Server neu starten, dann in Cockpit unter **Einstellungen → Google → Mit Google verbinden**.

## Schutzfilter für sensible Mails

In Gmail ein Label **`Cockpit-privat`** anlegen und Mails damit versehen (oder einen Filter dafür einrichten, z. B. für Arzt oder Bank). Solche Mails sieht die Assistentin nie, weder in der Suche noch im Briefing.

## Trennen

In Cockpit unter Einstellungen → Google → **Trennen** (widerruft den Zugang bei Google). Zusätzlich unter <https://myaccount.google.com/permissions> einsehbar.
