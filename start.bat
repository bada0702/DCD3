@echo off
title DCD3 - DataCenter Designer 3D
cd /d "%~dp0"

for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":5173 "') do (
    taskkill /f /pid %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":5174 "') do (
    taskkill /f /pid %%a >nul 2>&1
)

start "DCD3 Server" cmd /k "cd /d %~dp0 && npm run dev"

timeout /t 7 /nobreak >nul

start "" http://localhost:5173
