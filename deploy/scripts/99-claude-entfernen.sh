#!/usr/bin/env bash
# Letzter Schritt: Claude Code vom Server entfernen. Danach im Anthropic-Konto den Server-Token widerrufen
# (claude.ai → Einstellungen), sonst bleibt er gültig.
set -euo pipefail
echo "Dies entfernt Claude Code und ~/.claude für den Benutzer $(whoami)."
read -r -p "Wirklich? [ja/nein] " a
[ "$a" = "ja" ] || exit 1

command -v npm >/dev/null && npm uninstall -g @anthropic-ai/claude-code 2>/dev/null || true
rm -f "$HOME/.local/bin/claude"
rm -rf "$HOME/.local/share/claude" "$HOME/.claude" "$HOME/.claude.json"
# Token aus den Shell-Dateien entfernen
sed -i '/CLAUDE_CODE_OAUTH_TOKEN/d' "$HOME/.bashrc" "$HOME/.profile" 2>/dev/null || true
unset CLAUDE_CODE_OAUTH_TOKEN || true
echo "Entfernt. Jetzt noch den Token im Anthropic-Konto widerrufen."
