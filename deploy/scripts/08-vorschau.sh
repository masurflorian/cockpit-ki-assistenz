#!/usr/bin/env bash
# Vorschau des neuen Cockpit auf einer Kopie der echten Daten (ohne sudo, im Projektordner ~/cockpit).
#   ./deploy/scripts/08-vorschau.sh start    Daten kopieren, Vorschau bauen und starten (Port 3001)
#   ./deploy/scripts/08-vorschau.sh stop     Vorschau stoppen (Kopie bleibt zum Ansehen)
#   ./deploy/scripts/08-vorschau.sh weg      Vorschau stoppen UND die Kopie löschen
# Die echte App (Port 3000, ./data) wird nie verändert: Die Datenbank wird per SQLite-Backup kopiert (sicher bei
# laufender App), danach werden in der KOPIE alle Push-Geräte gelöscht.
source "$(dirname "$0")/lib.sh"
cd "$(dirname "$0")/../.."
DATA=./data
COPY=./data-vorschau
PROJECT=cockpit-vorschau
COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.preview.yml)

case "${1:-}" in
  start)
    [ -f "$DATA/cockpit.sqlite" ] || { echo "Keine Datenbank unter $DATA" >&2; exit 1; }
    command -v sqlite3 >/dev/null || { echo "sqlite3 fehlt (sudo apt install sqlite3)" >&2; exit 1; }
    [ -e "$COPY" ] && { echo "$COPY gibt es schon. Erst './deploy/scripts/08-vorschau.sh weg'." >&2; exit 1; }
    mkdir -p "$COPY"
    # Dateien (Dokumente, Wissen, Bilder) ohne Datenbank und ohne Backups
    rsync -a --exclude 'cockpit.sqlite*' --exclude backups "$DATA"/ "$COPY"/
    sqlite3 "$DATA/cockpit.sqlite" ".backup '$COPY/cockpit.sqlite'"
    sqlite3 "$COPY/cockpit.sqlite" "DELETE FROM push_subscriptions;"
    "${COMPOSE[@]}" up -d --build
    echo "Vorschau läuft auf 127.0.0.1:3001. Adresse für das iPhone (einmalig, braucht dein Ja):"
    echo "  sudo tailscale serve --bg --https=8443 3001"
    echo "Beenden: ./deploy/scripts/08-vorschau.sh stop   (und: sudo tailscale serve --https=8443 off)"
    ;;
  stop)
    "${COMPOSE[@]}" down
    ;;
  weg)
    confirm "Vorschau stoppen und die Kopie $COPY löschen?" || exit 1
    "${COMPOSE[@]}" down
    rm -rf "$COPY"
    ;;
  *)
    echo "Benutzung: $0 start|stop|weg" >&2
    exit 1
    ;;
esac
