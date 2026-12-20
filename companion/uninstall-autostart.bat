@echo off
title Presentation Studio Companion - Remove Autostart
setlocal

set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT=%STARTUP_DIR%\Presentation Studio Companion.lnk"
set "LAUNCHER=%STARTUP_DIR%\Presentation Studio Companion.vbs"

if exist "%SHORTCUT%" del "%SHORTCUT%"
if exist "%LAUNCHER%" del "%LAUNCHER%"
schtasks /delete /tn "Presentation Studio Companion" /f >nul 2>nul

echo Autostart removed.
echo The companion server will no longer start when you sign in to Windows.
echo Note: the server installs autostart again on its next start.
echo To keep it off, set PRESENTATION_STUDIO_NO_AUTOSTART_INSTALL=1.
echo.
echo This does not stop a server that is already running.
echo To stop it now, close its minimized window or press Ctrl+C in it.
pause
endlocal
