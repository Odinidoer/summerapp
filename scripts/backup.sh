#!/usr/bin/env bash
# 一键备份：打包项目源码 + .env + PostgreSQL 数据库 + 上传图片
# 用法：./scripts/backup.sh [输出目录]（默认输出到项目根目录下的 backups/）
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

env_value() {
  local key="$1" default="$2" val=""
  if [ -n "${!key:-}" ]; then
    echo "${!key}"
    return
  fi
  if [ -f .env ]; then
    val="$(grep -E "^${key}=" .env | tail -n 1 | cut -d= -f2- | tr -d '\"' || true)"
  fi
  echo "${val:-$default}"
}
DB_USER="$(env_value POSTGRES_USER blog)"
DB_NAME="$(env_value POSTGRES_DB blog)"

OUT_DIR="${1:-$APP_DIR/backups}"
mkdir -p "$OUT_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
NAME="summer-app-backup-$STAMP"
ARCHIVE="$OUT_DIR/$NAME.tar.gz"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> 检查运行中的容器"
RUNNING="$(docker compose ps --status running --services 2>/dev/null || true)"
for svc in db backend; do
  if ! echo "$RUNNING" | grep -qx "$svc"; then
    echo "错误：$svc 容器未运行，请先执行 docker compose up -d" >&2
    exit 1
  fi
done

STAGE="$TMP/$NAME"
mkdir -p "$STAGE/source" "$STAGE/uploads"

echo "==> [1/3] 导出 PostgreSQL 数据库（$DB_NAME）"
docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" \
  --clean --if-exists --no-owner > "$STAGE/db.sql"

echo "==> [2/3] 打包上传的图片"
docker compose exec -T backend tar -C /app/uploads -cf - . \
  | tar -C "$STAGE/uploads" -xf -
IMG_COUNT="$(find "$STAGE/uploads" -type f | wc -l | tr -d ' ')"

echo "==> [3/3] 打包项目源码（含 .env 与 .git）"
tar -C "$APP_DIR" -cf - \
  --exclude='./backups' \
  --exclude='./node_modules' \
  --exclude='./frontend/node_modules' \
  --exclude='./frontend/dist' \
  --exclude='./backend/uploads' \
  --exclude='__pycache__' \
  --exclude='*.pyc' \
  --exclude='.venv' \
  . | tar -C "$STAGE/source" -xf -

cat > "$STAGE/manifest.json" <<EOF
{
  "app": "summer-app",
  "created_at": "$(date -Iseconds)",
  "host": "$(hostname)",
  "db_name": "$DB_NAME",
  "db_user": "$DB_USER",
  "upload_files": $IMG_COUNT
}
EOF

echo "==> 写入归档 $ARCHIVE"
tar -C "$TMP" -czf "$ARCHIVE" "$NAME"

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
echo ""
echo "备份完成：$ARCHIVE（$SIZE，上传图片 $IMG_COUNT 个）"
echo "恢复命令：./scripts/restore.sh $(basename "$ARCHIVE") [目标目录]"
