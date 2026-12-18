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
echo Keep this window open while building presentations.
echo.
node server.js
echo.
echo Server stopped.
pause
