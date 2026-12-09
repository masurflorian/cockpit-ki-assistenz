#!/usr/bin/env bash
# Schritt 0: Die Netzwerkkarte fragt per DHCP nach IPv4 und IPv6.
# Hintergrund: Wurde Ubuntu ohne angestecktes Netzwerkkabel installiert, steht in der Netzwerk-Datei des Installers
# kein DHCP. Der Server bekommt dann nur IPv6 und erreicht GitHub und Docker Hub nicht (nur IPv4).
# Die Originaldatei bleibt unangetastet; eine Zusatzdatei ergänzt DHCP. Sicher: 'netplan try' macht
# die Änderung nach 2 Minuten selbst rückgängig, wenn du nicht mit Enter bestätigst.
. "$(dirname "$0")/lib.sh"
need_root
need_ubuntu

if ip -4 route | grep -q '^default'; then
  echo "IPv4 ist schon da:"; ip -4 -br a | grep -v '^lo'
  exit 0
fi

NIC=$(ip -o link show | awk -F': ' '$2 ~ /^en/ {print $2; exit}')
[ -n "$NIC" ] || { echo "Keine Ethernet-Karte (en…) gefunden. Ist das Kabel angeschlossen?" >&2; exit 1; }
echo "Netzwerkkarte: $NIC"
confirm "DHCP für IPv4 und IPv6 auf $NIC einschalten?" || exit 1

printf 'network:\n  version: 2\n  ethernets:\n    %s:\n      dhcp4: true\n      dhcp6: true\n' "$NIC" \
  > /etc/netplan/01-cockpit-netzwerk.yaml
chmod 600 /etc/netplan/01-cockpit-netzwerk.yaml
netplan try
ip -4 -br a | grep -v '^lo'
curl -4 -sI https://github.com | head -1
