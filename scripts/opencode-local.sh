#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/local-ollama-env.sh"

command -v opencode >/dev/null || { echo "Install OpenCode CLI: npm install --global @opencode/cli@latest" >&2; exit 1; }
ensure_local_ollama

if ! ollama show neon-gemma4-coder >/dev/null 2>&1; then
  echo "Gemma 4 is not installed yet. Run: $SCRIPT_DIR/install-local-model.sh" >&2
  exit 1
fi

cd "$REPO_ROOT"
exec opencode "$@"
