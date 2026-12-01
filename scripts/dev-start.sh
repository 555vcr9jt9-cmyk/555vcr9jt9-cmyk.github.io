#!/bin/sh
# 本機（沙箱）啟動腳本：PostgreSQL + S3 相容服務 + Next.js
set -e
cd "$(dirname "$0")/.."

pg_ctlcluster 16 main start 2>/dev/null || true

if ! ss -ltn 2>/dev/null | grep -q ':9100'; then
  S3_DEV_PORT=9100 nohup node scripts/dev-s3.cjs >/tmp/kb-s3.log 2>&1 &
  echo "S3 dev server started on :9100"
fi

if ! ss -ltn 2>/dev/null | grep -q ':8787'; then
  if [ -x "${OCR_VENV:-/opt/paddle-ocr-venv}/bin/python" ]; then
    setsid nohup sh scripts/start-ocr-mcp.sh >/tmp/ocr-mcp.log 2>&1 &
    echo "PaddleOCR MCP starting on :8787"
  else
    echo "略過 PaddleOCR：找不到 ${OCR_VENV:-/opt/paddle-ocr-venv}"
  fi
fi

if [ ! -d .next ]; then
  npm run build
fi

if ! ss -ltn 2>/dev/null | grep -q ':3000'; then
  nohup npx next start -H 0.0.0.0 -p 3000 >/tmp/kb-next.log 2>&1 &
  echo "Next.js started on :3000"
fi

echo "開啟 http://localhost:3000"
echo "示範帳號：coo6323@qq.com"
