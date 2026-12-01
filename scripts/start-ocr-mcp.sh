#!/bin/sh
# 啟動本機 PaddleOCR MCP 服務（預設 http://127.0.0.1:8787/mcp）
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VENV=${OCR_VENV:-/opt/paddle-ocr-venv}
if [ ! -x "$VENV/bin/python" ]; then
  echo "找不到 Python 虛擬環境：$VENV" >&2
  echo "請先建立並安裝：python3.12 -m venv $VENV && $VENV/bin/pip install -r $ROOT/scripts/ocr-requirements.txt" >&2
  exit 1
fi
exec "$VENV/bin/python" "$ROOT/scripts/paddle-ocr-mcp.py"
