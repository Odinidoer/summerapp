#!/bin/sh
set -e

# 容器内固定北京时间（POSIX TZ 写法，alpine 没有 tzdata 也能生效），与日志输出习惯一致
export TZ="${TZ:-CST-8}"

RAW_LOG=/var/log/nginx/access.raw.log
: > "$RAW_LOG"

# nginx 写结构化原始日志，这里着色后转发到容器 stdout，docker compose logs -f frontend 可见
tail -n 0 -f "$RAW_LOG" 2>/dev/null | awk -f /usr/local/bin/access-log.awk &

exec "$@"
