#!/bin/bash
# DCD3 - DataCenter Designer 3D 개발 서버 실행 스크립트 (Linux)
cd "$(dirname "$0")"

LOG_FILE="./dev-server.log"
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

kill_port 5173
kill_port 5174

nohup setsid npm run dev > "$LOG_FILE" 2>&1 < /dev/null &
DEV_PID=$!
disown "$DEV_PID"
echo "$DEV_PID" > "$PID_FILE"

sleep 7

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open http://localhost:5173 >/dev/null 2>&1 &
fi

echo "개발 서버가 백그라운드에서 실행 중입니다 (PID: $DEV_PID). 로그: $LOG_FILE, 종료: ./stop.sh"
