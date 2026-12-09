#!/usr/bin/env bash
# Gemeinsame Hilfen für die Einrichtungs-Skripte. Wird von den anderen Skripten geladen.
set -euo pipefail

need_root() {
  if [ "$(id -u)" -ne 0 ]; then
    echo "Bitte mit sudo starten: sudo $0" >&2
    exit 1
  fi
}

need_ubuntu() {
  . /etc/os-release
  if [ "${ID:-}" != "ubuntu" ]; then
    echo "Dieses Skript ist für Ubuntu gedacht (gefunden: ${ID:-unbekannt})." >&2
    exit 1
  fi
  echo "System: ${PRETTY_NAME}"
}

# Fragt nach einem Ja. Mit CONFIRM=ja in der Umgebung wird nicht gefragt (nur bewusst nutzen).
confirm() {
  [ "${CONFIRM:-}" = "ja" ] && return 0
  read -r -p "$1 [ja/nein] " answer
  [ "$answer" = "ja" ]
}
