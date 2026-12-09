#!/usr/bin/env bash
# Schritt 7: Nächtliches, verschlüsseltes Backup mit restic einrichten.
# Mit sudo ausführen: sudo ./07-backup.sh   (kann gefahrlos erneut laufen)
# Ziel vorerst ein Ordner auf der Server-Platte (/var/backups/cockpit-restic): schützt vor Fehlern
# bei Umbauten und Migrationen, NICHT vor Plattenschaden oder Diebstahl. Ein externes Ziel kommt später.
source "$(dirname "$0")/lib.sh"
need_root
need_ubuntu

USER_HOME=$(getent passwd "${SUDO_USER:-$(logname)}" | cut -d: -f6)
COCKPIT_DATA="${COCKPIT_DATA:-$USER_HOME/cockpit/data}"
REPO=/var/backups/cockpit-restic
PASSFILE=/root/.config/cockpit-backup/restic-passwort
SRC="$(cd "$(dirname "$0")/.." && pwd)/backup"

[ -f "$COCKPIT_DATA/cockpit.sqlite" ] || { echo "Keine Datenbank unter $COCKPIT_DATA (App gestartet?)" >&2; exit 1; }

apt-get -y install restic sqlite3

# Passwort für das Archiv: einmal zufällig erzeugen, nur root kann es lesen.
if [ ! -f "$PASSFILE" ]; then
  install -d -m 700 "$(dirname "$PASSFILE")"
  (umask 077; openssl rand -base64 32 > "$PASSFILE")
  echo "Archiv-Passwort erzeugt: $PASSFILE"
fi

cat > /etc/cockpit-backup.conf <<CONF
COCKPIT_DATA=$COCKPIT_DATA
RESTIC_REPOSITORY=$REPO
RESTIC_PASSWORD_FILE=$PASSFILE
CONF
chmod 600 /etc/cockpit-backup.conf

if [ ! -f "$REPO/config" ]; then
  install -d -m 700 "$REPO"
  RESTIC_REPOSITORY=$REPO RESTIC_PASSWORD_FILE=$PASSFILE restic init
fi

install -m 755 "$SRC/cockpit-backup.sh" /usr/local/sbin/cockpit-backup

cat > /etc/systemd/system/cockpit-backup.service <<'UNIT'
[Unit]
Description=Cockpit-Backup (restic)
After=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/cockpit-backup
Nice=10
IOSchedulingClass=idle
UNIT

cat > /etc/systemd/system/cockpit-backup.timer <<'UNIT'
[Unit]
Description=Cockpit-Backup jede Nacht

[Timer]
OnCalendar=*-*-* 03:30
RandomizedDelaySec=10m
Persistent=true

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now cockpit-backup.timer

echo "Erstes Backup läuft ..."
if ! systemctl start cockpit-backup.service; then
  journalctl -u cockpit-backup.service -n 30 --no-pager
  echo "Erstes Backup fehlgeschlagen (siehe oben)." >&2
  exit 1
fi
journalctl -u cockpit-backup.service -n 15 --no-pager
RESTIC_REPOSITORY=$REPO RESTIC_PASSWORD_FILE=$PASSFILE restic snapshots
systemctl list-timers cockpit-backup.timer --no-pager

cat <<TXT

Fertig. Wichtig: Das Archiv-Passwort zusätzlich in deinen Passwortmanager übernehmen,
sonst ist ein späteres externes Backup ohne diesen Server nicht lesbar:
  sudo cat $PASSFILE
TXT
