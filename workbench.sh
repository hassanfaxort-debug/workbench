#!/usr/bin/env zsh
set -e

export PATH="$HOME/.orbstack/bin:$HOME/.local/node/bin:$HOME/.bun/bin:/usr/local/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
PID_FILE="$ROOT_DIR/.blinko/workbench-dev.pid"
LOG_FILE="$ROOT_DIR/.blinko/workbench-dev.log"

mkdir -p "$ROOT_DIR/.blinko"

case "${1:-status}" in
  start)
    echo "▶ 启动 PostgreSQL 数据库容器..."
    cd "$ROOT_DIR"
    docker compose -f docker-compose.dev-db.yml up -d
    bun run prisma:migrate:deploy >/dev/null

    if lsof -ti:1111 >/dev/null 2>&1; then
      echo "✓ 工作台已在运行：http://localhost:1111"
      exit 0
    fi

    echo "▶ 启动私人工作台服务..."
    cd "$ROOT_DIR/server"
    nohup bun --env-file ../.env index.ts > "$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
    sleep 2
    echo "✓ 启动完成！浏览器打开：http://localhost:1111"
    ;;
  stop)
    echo "■ 停止私人工作台服务..."
    if [ -f "$PID_FILE" ]; then
      kill "$(cat "$PID_FILE")" 2>/dev/null || true
      rm -f "$PID_FILE"
    fi
    lsof -ti:1111 | xargs kill 2>/dev/null || true
    echo "✓ Web 服务已停止（PostgreSQL 容器保持运行，如需关闭可执行：docker compose -f docker-compose.dev-db.yml stop）"
    ;;
  status)
    docker ps --filter name=workbench-postgres-dev --format "数据库容器: {{.Names}} ({{.Status}})"
    if curl -sf http://localhost:1111/health >/dev/null 2>&1; then
      echo "工作台服务: 运行中 (http://localhost:1111)"
    else
      echo "工作台服务: 未运行（执行 ./workbench.sh start 启动）"
    fi
    ;;
  logs)
    tail -n 80 -f "$LOG_FILE"
    ;;
  *)
    echo "用法: ./workbench.sh {start|stop|status|logs}"
    exit 1
    ;;
esac
