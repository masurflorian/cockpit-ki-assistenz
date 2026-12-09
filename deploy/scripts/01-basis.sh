#!/usr/bin/env bash
# Schritt 1: Updates, automatische Sicherheitsupdates, kein Ruhezustand.
# Kann gefahrlos mehrfach laufen.
. "$(dirname "$0")/lib.sh"
need_root
need_ubuntu

# needrestart darf nicht nachfragen (a = automatisch, ohne Dienste unnötig neu zu starten)
export NEEDRESTART_MODE=a
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get -y full-upgrade
apt-get -y install unattended-upgrades curl ca-certificates gnupg ufw

# Sicherheitsupdates automatisch, aber NIE automatisch neu starten:
# Nach Kernel-/Treiber-Updates sollte man bewusst neu starten und prüfen, dass die Entsperrung klappt.
cat > /etc/apt/apt.conf.d/52cockpit-kein-auto-reboot <<'CONF'
Unattended-Upgrade::Automatic-Reboot "false";
CONF
dpkg-reconfigure -f noninteractive unattended-upgrades

# Kein Ruhezustand: ein Server muss immer erreichbar sein
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target

# Laptop als Server: Deckel zuklappen darf ihn nicht ausschalten oder schlafen legen
mkdir -p /etc/systemd/logind.conf.d
cat > /etc/systemd/logind.conf.d/cockpit-deckel.conf <<'CONF'
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
CONF
systemctl restart systemd-logind || true

# Bildschirm nach 60 s Inaktivität aus (Konsole), spart Strom und schont das Display
grep -q "consoleblank" /etc/default/grub || {
  sed -i 's/^GRUB_CMDLINE_LINUX_DEFAULT="\(.*\)"/GRUB_CMDLINE_LINUX_DEFAULT="\1 consoleblank=60"/' /etc/default/grub
  update-grub
}

echo "Fertig. Falls ein Neustart nötig ist (/var/run/reboot-required), jetzt: sudo reboot"
[ -f /var/run/reboot-required ] && echo ">>> Neustart nötig." || true
