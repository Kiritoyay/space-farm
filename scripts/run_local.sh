#!/usr/bin/env sh
# Sobe o servidor local do Fazenda Pixel (http://127.0.0.1:8000).
# Uso (na raiz do projeto): ./scripts/run_local.sh [porta]
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT"

PORT="${1:-8000}"
HOST="${BIND_HOST:-127.0.0.1}"

if [ -n "${PYTHON:-}" ]; then
  PY="$PYTHON"
elif [ -x ".venv/bin/python" ]; then
  PY=".venv/bin/python"
elif [ -x ".venv/Scripts/python.exe" ]; then
  PY=".venv/Scripts/python.exe"
else
  PY="python3"
fi

if [ ! -f ".env" ]; then
  echo "[Fazenda Pixel] .env ausente: usando padrões de desenvolvimento (ALLOW_DEV_AUTH=true)." >&2
fi

echo "[Fazenda Pixel] http://${HOST}:${PORT}  (Ctrl+C para parar)"
exec "$PY" -m uvicorn backend.main:app --host "$HOST" --port "$PORT"
