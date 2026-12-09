#!/usr/bin/env bash
# Nächtliches Backup von Cockpit mit restic (verschlüsselt).
# Wird von 07-backup.sh nach /usr/local/sbin/cockpit-backup kopiert und vom systemd-Timer
# cockpit-backup.timer jede Nacht als root gestartet. Von Hand: sudo cockpit-backup
set -euo pipefail

CONF=/etc/cockpit-backup.conf
[ -f "$CONF" ] || { echo "Fehlt: $CONF (07-backup.sh ausführen)" >&2; exit 1; }
# shellcheck source=/dev/null
. "$CONF"   # setzt COCKPIT_DATA, RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE

DB="$COCKPIT_DATA/cockpit.sqlite"
STAGE=/var/lib/cockpit-backup/stage
[ -f "$DB" ] || { echo "Datenbank nicht gefunden: $DB" >&2; exit 1; }

# 1. Datenbank konsistent kopieren, während die App läuft (SQLite-Online-Backup).
#    Als Besitzer der Datenbank, damit keine root-eigenen -wal/-shm-Dateien entstehen,
#    die der App-Container (Benutzer node) dann nicht mehr schreiben dürfte.
owner_uid=$(stat -c %u "$DB")
owner_gid=$(stat -c %g "$DB")
as_owner() { setpriv --reuid="$owner_uid" --regid="$owner_gid" --clear-groups "$@"; }
install -d -m 700 -o "$owner_uid" -g "$owner_gid" "$STAGE"
rm -f "$STAGE"/cockpit.sqlite*
as_owner sqlite3 "$DB" ".timeout 15000" ".backup '$STAGE/cockpit.sqlite'"
[ "$(as_owner sqlite3 "$STAGE/cockpit.sqlite" 'PRAGMA quick_check')" = "ok" ] \
  || { echo "Kopie der Datenbank ist beschädigt, Backup abgebrochen." >&2; exit 1; }

# 2. Kopie plus alle übrigen Daten (Dokumente, Wissen, Regeln) sichern.
#    Die laufende Datenbank und die Kopien vor Migrationen (data/backups) bleiben draußen.
restic backup --host cockpit --tag nachts \
  --exclude "$DB" --exclude "$DB-wal" --exclude "$DB-shm" \
  --exclude "$COCKPIT_DATA/backups" \
  "$STAGE/cockpit.sqlite" "$COCKPIT_DATA"

# 3. Alte Stände ausdünnen: 14 Tage, 8 Wochen, 12 Monate.
restic forget --host cockpit --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune

# 4. Sonntags das Archiv prüfen (Struktur plus 5 % der Daten).
if [ "$(date +%u)" = 7 ]; then
  restic check --read-data-subset=5%
fi

rm -f "$STAGE"/cockpit.sqlite*

# 5. Merker für die App: „Einstellungen → System“ zeigt die jüngste Datei in data/backups.
install -d -o "$owner_uid" -g "$owner_gid" "$COCKPIT_DATA/backups"
touch "$COCKPIT_DATA/backups/letztes-restic-backup"
chown "$owner_uid:$owner_gid" "$COCKPIT_DATA/backups/letztes-restic-backup"

echo "Backup fertig: $(date '+%F %T')"
