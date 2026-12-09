#!/usr/bin/env bash
# Schritt 5: Festplatte automatisch per TPM entsperren (Clevis), damit der Server nach Stromausfall allein hochkommt.
# Voraussetzungen: Installation mit LUKS-Verschlüsselung (LVM), Secure Boot AN, TPM 2.0 aktiv.
# WICHTIG: Das LUKS-Passwort aus der Installation bleibt der Notfall-Schlüssel (auf Papier aufbewahren).
# Quelle: ubuntu.com/server/docs/how-to/security/tpm-backed-luks-decryption-with-clevis
. "$(dirname "$0")/lib.sh"
need_root
need_ubuntu

mokutil --sb-state 2>/dev/null | grep -qi enabled || {
  echo "Secure Boot ist AUS. Ohne Secure Boot schützt die TPM-Bindung kaum. Erst im BIOS einschalten." >&2
  exit 1
}
[ -e /dev/tpmrm0 ] || { echo "Kein TPM 2.0 gefunden (/dev/tpmrm0). Im BIOS fTPM/PTT einschalten." >&2; exit 1; }

echo "Verschlüsselte Partitionen:"
lsblk -f | grep -i crypto_LUKS || { echo "Keine LUKS-Partition gefunden." >&2; exit 1; }
DEV="${1:-}"
if [ -z "$DEV" ]; then
  echo "Aufruf: sudo $0 /dev/<partition mit crypto_LUKS>   (z. B. /dev/nvme0n1p3 oder /dev/sda3)" >&2
  exit 1
fi

apt-get update
apt-get -y install clevis clevis-tpm2 clevis-dracut clevis-luks

confirm "Jetzt $DEV an das TPM binden? Das LUKS-Passwort wird einmal abgefragt." || exit 1
# sha256 ausdrücklich, sonst scheitert Clevis bei TPMs mit mehreren Hash-Bänken
clevis luks bind -d "$DEV" tpm2 '{"pcr_ids":"7","pcr_bank":"sha256"}'
dracut -f
clevis luks list -d "$DEV"

echo ">>> Jetzt neu starten und prüfen, dass der Server OHNE Passwortabfrage hochkommt."
echo ">>> Nach BIOS-Updates oder geänderten Secure-Boot-Schlüsseln fragt er wieder nach dem Passwort:"
echo ">>> dann entsperren, 'clevis luks list -d $DEV' ansehen, den alten Slot mit 'clevis luks unbind -d $DEV -s <Slot>' lösen,"
echo ">>> dieses Skript erneut starten."
