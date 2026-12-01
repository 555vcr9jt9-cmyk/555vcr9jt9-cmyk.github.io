#!/bin/sh
# 整站部署：Postgres(pgvector) + MinIO + PaddleOCR MCP + Next.js
set -e
cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "找不到 docker，請先安裝 Docker Engine 與 Compose 插件。" >&2
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  echo "找不到 docker compose，請安裝 Compose 插件。" >&2
  exit 1
fi

random_secret() {
  tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32
}

if [ ! -f .env.prod ]; then
  if [ ! -f .env.prod.example ]; then
    echo "缺少 .env.prod.example" >&2
    exit 1
  fi
  cp .env.prod.example .env.prod
  PG_PASS=$(random_secret)
  S3_PASS=$(random_secret)
  OCR_TOKEN=$(random_secret)
  sed -i "s/change-me-postgres/$PG_PASS/; s/change-me-minio/$S3_PASS/; s/change-me-ocr-token/$OCR_TOKEN/" .env.prod
  chmod 600 .env.prod
  echo "已生成 .env.prod（Postgres / MinIO / OCR 使用隨機密碼）"
fi

set -a
. ./.env.prod
set +a
APP_PORT=${APP_PORT:-3000}

echo "開始建置並啟動（首次會下載 PaddleOCR 模型，可能需要數分鐘）…"
$DC --env-file .env.prod -f docker-compose.prod.yml up -d --build

probe() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -m 2 "$1" >/dev/null 2>&1
  else
    wget -q -T 2 -O /dev/null "$1"
  fi
}

echo "等待網站就緒…"
ready=0
i=0
while [ "$i" -lt 80 ]; do
  if probe "http://127.0.0.1:${APP_PORT}/login"; then
    ready=1
    break
  fi
  i=$((i + 1))
  sleep 3
done

if [ "$ready" = "1" ]; then
  echo "部署完成：http://<伺服器位址>:${APP_PORT}"
else
  echo "尚未就緒，請查看日誌：" >&2
  echo "  $DC --env-file .env.prod -f docker-compose.prod.yml logs -f app ocr" >&2
fi

echo
echo "常用指令："
echo "  日誌      $DC --env-file .env.prod -f docker-compose.prod.yml logs -f app"
echo "  重啟      $DC --env-file .env.prod -f docker-compose.prod.yml restart app"
echo "  更新部署  $DC --env-file .env.prod -f docker-compose.prod.yml up -d --build"
echo "  匯入舊資料 $DC --env-file .env.prod -f docker-compose.prod.yml exec app node scripts/import-export.mjs"
