#!/bin/bash
# DCD3 - DataCenter Designer 3D 개발 서버 종료 스크립트 (Linux)
cd "$(dirname "$0")"

PID_FILE="./dev-server.pid"

kill_port() {
  local port=$1
  if command -v fuser >/dev/null 2>&1; then
    fuser -k "${port}/tcp" >/dev/null 2>&1
  elif command -v lsof >/dev/null 2>&1; then
    local pid
    pid=$(lsof -ti tcp:"${port}" 2>/dev/null)
    [ -n "$pid" ] && kill -9 $pid >/dev/null 2>&1
  fi
  return 0
}

if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if kill -0 "$PID" >/dev/null 2>&1; then
    kill -TERM "-$PID" >/dev/null 2>&1 || kill -TERM "$PID" >/dev/null 2>&1
    sleep 1
  fi
  rm -f "$PID_FILE"
fi

kill_port 5173
kill_port 5174

echo "개발 서버를 종료했습니다."
