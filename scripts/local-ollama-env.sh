#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
LOCAL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/neon-ollama"

export OLLAMA_HOST=127.0.0.1:11435
export OLLAMA_MODELS="$LOCAL_DIR/ollama-models"
export OLLAMA_IGPU_ENABLE=1
export OLLAMA_VULKAN=1
export GGML_VK_VISIBLE_DEVICES=0
export OLLAMA_MAX_LOADED_MODELS=1
export OLLAMA_NUM_PARALLEL=1
export OLLAMA_FLASH_ATTENTION=1
export OLLAMA_CONTEXT_LENGTH=8192

mkdir -p "$OLLAMA_MODELS"

ensure_local_ollama() {
  if curl -fsS "http://$OLLAMA_HOST/api/version" >/dev/null 2>&1; then
    return
  fi

  nohup ollama serve >>"$LOCAL_DIR/ollama.log" 2>&1 </dev/null &
  echo "$!" > "$LOCAL_DIR/ollama.pid"

  for _ in $(seq 1 60); do
    if curl -fsS "http://$OLLAMA_HOST/api/version" >/dev/null 2>&1; then
      return
    fi
    sleep 1
  done

  echo "Local Ollama did not start. See $LOCAL_DIR/ollama.log" >&2
  return 1
}
