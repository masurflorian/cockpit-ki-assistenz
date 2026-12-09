#!/usr/bin/env bash
# Schritt 4: Tailscale installieren und anmelden. Der Server ist danach nur über Tailscale erreichbar.
# 'tailscale serve' (HTTPS für die App) wird erst gesetzt, wenn die App läuft, und die Syntax
# ändert sich zwischen Versionen: vorher 'tailscale serve --help' lesen.
. "$(dirname "$0")/lib.sh"
need_root
need_ubuntu

command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh

echo "Gleich erscheint ein Anmelde-Link. Öffne ihn am Mac im Browser und bestätige den Server."
tailscale up --hostname=cockpit

# Firewall: SSH und Tailscale erlauben, sonst nichts von außen
ufw allow OpenSSH
ufw allow in on tailscale0
ufw --force enable
tailscale status
echo "Im Tailscale-Adminbereich (login.tailscale.com) noch einschalten: MagicDNS und HTTPS-Zertifikate."
