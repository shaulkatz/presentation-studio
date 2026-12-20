@echo off
title Presentation Studio Companion
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on this computer.
  echo Install Node.js 18 or newer from https://nodejs.org and run again.
  pause
  exit /b 1
)
echo Starting Presentation Studio companion server...
echo Keep this window open. The supervisor restarts the server
echo by itself after a phone-triggered update or a crash.
echo The phone link and pairing code are printed below.
echo.
if exist "supervisor.js" (
  node supervisor.js
) else (
  node server.js
)
echo.
echo Server stopped.
pause
