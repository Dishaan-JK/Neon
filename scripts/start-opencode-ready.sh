#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
source "$SCRIPT_DIR/local-ollama-env.sh"

CODE_MODEL="qwen2.5-coder:14b"
CHECK_MODEL="qwen3:14b"
MODEL_KEEP_ALIVE="${NEON_MODEL_KEEP_ALIVE:-24h}"
OPEN_UI=0

if [[ "${1:-}" == "--open" ]]; then
  OPEN_UI=1
  shift
fi

command -v ollama >/dev/null || { echo "Install Ollama first: https://ollama.com/download" >&2; exit 1; }
command -v opencode >/dev/null || { echo "Install OpenCode: npm install --global @opencode/cli@latest" >&2; exit 1; }
ensure_local_ollama

for model in "$CODE_MODEL" "$CHECK_MODEL"; do
  if ! ollama show "$model" >/dev/null 2>&1; then
    echo "Model '$model' is missing. Run: $SCRIPT_DIR/install-local-model.sh" >&2
    exit 1
  fi
done

echo "Loading $CODE_MODEL onto the GPU; keep-alive is $MODEL_KEEP_ALIVE."
curl --fail --silent --show-error --max-time 900 \
  -H 'Content-Type: application/json' \
  -d "{\"model\":\"$CODE_MODEL\",\"keep_alive\":\"$MODEL_KEEP_ALIVE\"}" \
  "http://$OLLAMA_HOST/api/generate" >/dev/null

cd "$REPO_ROOT"
if ! opencode service status >/dev/null 2>&1; then
  opencode service start
fi
opencode service status
echo "Ready: Qwen2.5 Coder is preloaded; Qwen3 loads when the checker is first used."
echo "OpenCode model selection keeps the Ollama catalog; the two Qwen CPU duplicates are hidden."
if (( OPEN_UI )); then
  exec opencode "$@"
fi
