#!/usr/bin/env bash
# Schritt 6: Cockpit-App auf dem Server starten (Docker Compose) und per Tailscale erreichbar machen.
# Ohne sudo ausführen, als der normale Benutzer in ~/cockpit (er muss in der Gruppe "docker" sein).
# Die Schlüssel (OpenRouter, Google) trägt man selbst in .env ein; dieses Skript erzeugt nur die Zufallswerte.
set -euo pipefail
cd "$(dirname "$0")/../.."

command -v docker >/dev/null || { echo "Docker fehlt (Schritt 3)." >&2; exit 1; }
mkdir -p data

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  # Entwicklungsmodus aus, sonst wäre die Tailscale-Prüfung abgeschaltet
  sed -i 's/^NODE_ENV=.*/# NODE_ENV (Compose setzt production)/' .env
  sed -i "s/^COCKPIT_APPROVAL_SECRET=.*/COCKPIT_APPROVAL_SECRET=$(openssl rand -hex 32)/" .env
  echo "COCKPIT_SECRET_KEY=$(openssl rand -hex 32)" >> .env
  echo ".env angelegt (Rechte 600). Zufallswerte sind gesetzt."
fi

missing=0
for v in OPENROUTER_API_KEY COCKPIT_ALLOWED_LOGINS; do
  grep -Eq "^${v}=.+" .env || { echo "In .env fehlt noch: ${v}  (selbst eintragen: nano .env)"; missing=1; }
done
[ "$missing" = 0 ] || { echo "Bitte .env ausfüllen und das Skript erneut starten."; exit 1; }

docker compose up -d --build
docker compose ps
echo "Warte auf die App ..."
for _ in $(seq 1 30); do
  curl -fs http://127.0.0.1:3000/ >/dev/null && break || sleep 2
done
curl -fs http://127.0.0.1:3000/ >/dev/null && echo "App läuft auf 127.0.0.1:3000" || { echo "App antwortet nicht: docker compose logs app" >&2; exit 1; }

cat <<'TXT'

Jetzt per Tailscale von außen erreichbar machen (nur im eigenen Tailnet, mit HTTPS):
  1. 'tailscale serve --help' lesen (die Schreibweise ändert sich zwischen Versionen).
  2. Üblich:  sudo tailscale serve --bg 3000
  3. Mit 'tailscale serve status' die Adresse (https://cockpit.<dein-tailnet>.ts.net) ansehen und am iPhone öffnen.
TXT
