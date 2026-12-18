@echo off
title Presentation Studio Companion - Remove Autostart
setlocal

set "SHORTCUT=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Presentation Studio Companion.lnk"

if exist "%SHORTCUT%" (
  del "%SHORTCUT%"
  if exist "%SHORTCUT%" (
    echo Could not remove the Startup shortcut:
    echo %SHORTCUT%
    pause
    exit /b 1
  )
  echo Autostart removed.
  echo The companion server will no longer start when you sign in to Windows.
) else (
  echo Autostart is not installed. Nothing to remove.
)

echo.
echo Note: this does not stop a server that is already running.
echo To stop it now, close its minimized window or press Ctrl+C in it.
pause
endlocal
