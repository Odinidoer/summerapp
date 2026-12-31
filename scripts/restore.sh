#!/usr/bin/env bash
# 一键恢复：从备份包还原源码、PostgreSQL 数据库、上传图片并启动容器
# 用法：./scripts/restore.sh <备份文件.tar.gz> [目标目录] [--force] [--with-nginx]
#   --force       目标目录非空时强制覆盖恢复（会先停掉目标目录已有容器）
#   --with-nginx  自动把 80 端口反代配置安装到宿主机 nginx（需要 sudo 权限）
set -euo pipefail

usage() {
  echo "用法: $0 <备份文件.tar.gz> [目标目录] [--force] [--with-nginx]"
  echo "  目标目录默认: \$PWD/summer-app"
}

ARCHIVE=""
TARGET=""
FORCE=0
WITH_NGINX=0

for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --with-nginx) WITH_NGINX=1 ;;
    -h|--help) usage; exit 0 ;;
    *)
      if [ -z "$ARCHIVE" ]; then
        ARCHIVE="$arg"
      elif [ -z "$TARGET" ]; then
        TARGET="$arg"
      else
        echo "未知参数: $arg" >&2
        usage
        exit 1
      fi
      ;;
  esac
done

if [ -z "$ARCHIVE" ]; then
  usage
  exit 1
fi

if [ ! -f "$ARCHIVE" ]; then
  echo "错误：找不到备份文件 $ARCHIVE" >&2
  exit 1
fi
ARCHIVE="$(cd "$(dirname "$ARCHIVE")" && pwd)/$(basename "$ARCHIVE")"

if ! command -v docker >/dev/null 2>&1; then
  echo "错误：未安装 docker" >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "错误：未安装 docker compose 插件" >&2
  exit 1
fi

TARGET="${TARGET:-$PWD/summer-app}"
if [ -d "$TARGET" ] && [ -n "$(ls -A "$TARGET" 2>/dev/null)" ] && [ "$FORCE" -ne 1 ]; then
  echo "错误：目标目录 $TARGET 非空，如需覆盖请加 --force" >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> 解压备份包"
tar -C "$TMP" -xzf "$ARCHIVE"
STAGE="$(find "$TMP" -maxdepth 1 -mindepth 1 -type d | head -n 1)"
if [ -z "$STAGE" ] || [ ! -f "$STAGE/db.sql" ] || [ ! -d "$STAGE/source" ]; then
  echo "错误：备份包结构不正确" >&2
  exit 1
fi
if [ -f "$STAGE/manifest.json" ]; then
  echo "    备份信息：$(tr -d '\n' < "$STAGE/manifest.json")"
fi

if [ "$FORCE" -eq 1 ] && [ -f "$TARGET/docker-compose.yml" ]; then
  echo "==> 停止目标目录已有容器"
  (cd "$TARGET" && docker compose down 2>/dev/null || true)
fi

echo "==> 恢复项目源码到 $TARGET"
mkdir -p "$TARGET"
cp -a "$STAGE/source/." "$TARGET/"
cd "$TARGET"

# 读取 .env 时不让文件值覆盖调用方已导出的环境变量（便于临时改端口测试）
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

echo "==> 启动数据库容器"
docker compose up -d db

echo "==> 等待数据库就绪"
DB_READY=0
for _ in $(seq 1 60); do
  if docker compose exec -T db pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
    DB_READY=1
    break
  fi
  sleep 2
done
if [ "$DB_READY" -ne 1 ]; then
  echo "错误：数据库启动超时" >&2
  exit 1
fi

echo "==> 导入数据库"
docker compose exec -T db psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -q < "$STAGE/db.sql" >/dev/null

echo "==> 构建并启动应用容器（首次构建需要几分钟）"
docker compose up -d --build

echo "==> 等待后端健康检查通过"
HEALTHY=0
for _ in $(seq 1 90); do
  if docker compose ps backend 2>/dev/null | grep -q '(healthy)'; then
    HEALTHY=1
    break
  fi
  sleep 2
done
if [ "$HEALTHY" -ne 1 ]; then
  echo "错误：后端启动超时，请执行 docker compose logs backend 查看日志" >&2
  exit 1
fi

echo "==> 恢复上传的图片"
if [ -n "$(ls -A "$STAGE/uploads" 2>/dev/null)" ]; then
  tar -C "$STAGE/uploads" -cf - . | docker compose exec -T backend tar -C /app/uploads -xf -
  IMG_COUNT="$(find "$STAGE/uploads" -type f | wc -l | tr -d ' ')"
  echo "    已恢复 $IMG_COUNT 个文件"
else
  echo "    备份中没有上传图片，跳过"
fi

if [ "$WITH_NGINX" -eq 1 ]; then
  echo "==> 安装宿主机 nginx 80 端口反代配置"
  if [ -f /etc/nginx/sites-available/default ] && [ -f "$TARGET/deploy/nginx/port80.conf" ]; then
    SUDO=""
    [ "$(id -u)" -ne 0 ] && SUDO="sudo"
    $SUDO cp /etc/nginx/sites-available/default /etc/nginx/sites-available/default.bak 2>/dev/null || true
    $SUDO cp "$TARGET/deploy/nginx/port80.conf" /etc/nginx/sites-available/default
    if $SUDO nginx -t >/dev/null 2>&1; then
      $SUDO systemctl reload nginx
      echo "    nginx 已重载，可通过 80 端口访问"
    else
      echo "警告：nginx 配置校验失败，已跳过重载" >&2
    fi
  else
    echo "    未检测到宿主机 nginx，跳过"
  fi
fi

echo ""
echo "恢复完成！容器状态："
docker compose ps --format 'table {{.Name}}\t{{.Status}}\t{{.Ports}}'
echo ""
echo "访问地址：http://<服务器IP>/ 或 http://<服务器IP>:${WEB_PORT:-8080}"
if [ "$WITH_NGINX" -ne 1 ]; then
  echo "如需 80 端口访问，可执行："
  echo "  sudo cp $TARGET/deploy/nginx/port80.conf /etc/nginx/sites-available/default"
  echo "  sudo nginx -t && sudo systemctl reload nginx"
fi
