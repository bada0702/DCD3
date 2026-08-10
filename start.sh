#!/bin/bash
# DCD3 - DataCenter Designer 3D 개발 서버 실행 스크립트 (Linux)
cd "$(dirname "$0")"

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

kill_port 5173
kill_port 5174

npm run dev &
DEV_PID=$!

sleep 7

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open http://localhost:5173 >/dev/null 2>&1 &
fi

wait "$DEV_PID"
