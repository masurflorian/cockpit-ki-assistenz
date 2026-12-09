#!/usr/bin/env bash
# Schritt 2: NVIDIA-Treiber für die GTX 1650 (Ollama). Danach Neustart, dann nvidia-smi prüfen.
. "$(dirname "$0")/lib.sh"
need_root
need_ubuntu

if command -v nvidia-smi >/dev/null && nvidia-smi >/dev/null 2>&1; then
  echo "Treiber läuft schon:"; nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv
  exit 0
fi

echo "Secure Boot: $(mokutil --sb-state 2>/dev/null || echo 'unbekannt (mokutil fehlt)')"
echo "Verfügbare Treiber:"
ubuntu-drivers list --gpgpu || true

confirm "Empfohlenen Treiber jetzt installieren?" || { echo "Abgebrochen."; exit 1; }
ubuntu-drivers install --gpgpu

# nvidia-smi gehört zu einem eigenen Paket, das ubuntu-drivers nicht mitbringt (Version passend zu den Modulen)
mods=$(dpkg-query -W -f='${Package}\n' 'linux-modules-nvidia-*-generic' 2>/dev/null | head -1)
branch=$(echo "$mods" | sed -E 's/^linux-modules-nvidia-([0-9]+).*/\1/')
case "$mods" in *-server-*) suffix="-server" ;; *) suffix="" ;; esac
[ -n "$branch" ] && apt-get -y install "nvidia-utils-${branch}${suffix}"

# Treiber nicht von selbst mitten im Betrieb aktualisieren lassen (Secure-Boot-Risiko)
for p in $(dpkg -l | awk '/^ii +(nvidia-driver|nvidia-dkms|linux-modules-nvidia)/ {print $2}'); do
  apt-mark hold "$p"
done

echo ">>> Jetzt neu starten (sudo reboot). Falls ein blauer Bildschirm 'MOK' erscheint: Monitor und Tastatur"
echo ">>> anschließen und 'Enroll MOK' mit dem beim Installieren vergebenen Passwort bestätigen."
echo ">>> Danach prüfen: nvidia-smi"
