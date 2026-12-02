#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
source "$SCRIPT_DIR/local-ollama-env.sh"

command -v ollama >/dev/null || { echo "Install Ollama first: https://ollama.com/download" >&2; exit 1; }
ensure_local_ollama

ollama pull qwen2.5-coder:14b
ollama pull qwen3:14b
echo "Installed the Qwen2.5 Coder and Qwen3 pair under $OLLAMA_MODELS."
