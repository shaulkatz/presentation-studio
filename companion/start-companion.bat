@echo off
chcp 65001 >nul
title Presentation Studio Companion
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js לא נמצא במחשב.
  echo התקינו Node.js 18 ומעלה מ־https://nodejs.org ואז הפעילו שוב.
  pause
  exit /b 1
)

echo מפעיל את השרת המלווה של סטודיו המצגות...
echo השאירו את החלון פתוח בזמן בניית מצגות.
echo.
node server.js
echo.
echo השרת נעצר.
pause
