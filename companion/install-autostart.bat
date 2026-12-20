@echo off
title Presentation Studio Companion - Install Autostart
setlocal

set "COMPANION_DIR=%~dp0"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT=%STARTUP_DIR%\Presentation Studio Companion.lnk"

if not exist "%COMPANION_DIR%start-companion.bat" (
  echo Could not find start-companion.bat next to this file.
  echo Keep install-autostart.bat inside the companion folder and run it again.
  pause
  exit /b 1
)

if not exist "%STARTUP_DIR%" mkdir "%STARTUP_DIR%"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:SHORTCUT); $s.TargetPath = $env:ComSpec; $s.Arguments = '/c \"' + $env:COMPANION_DIR + 'start-companion.bat\"'; $s.WorkingDirectory = $env:COMPANION_DIR; $s.WindowStyle = 7; $s.Description = 'Presentation Studio local companion server'; $s.Save()"

if errorlevel 1 (
  echo Failed to create the Startup shortcut.
  pause
  exit /b 1
)

if not exist "%SHORTCUT%" (
  echo Failed to create the Startup shortcut.
  pause
  exit /b 1
)

schtasks /create /tn "Presentation Studio Companion" /sc onlogon /tr "\"%COMPANION_DIR%start-companion.bat\"" /rl limited /f >nul 2>nul
if errorlevel 1 echo Note: the logon scheduled task could not be created; the Startup shortcut still works.

echo Autostart installed.
echo The companion server will start minimized every time you sign in to Windows.
echo Keep this companion folder where it is. If you move it, run this file again.
echo To remove autostart later, run uninstall-autostart.bat.
echo.

netstat -ano | findstr /C:":17321" | findstr /C:"LISTENING" >nul
if errorlevel 1 (
  echo Starting the companion server now, minimized...
  start /min "" "%COMPANION_DIR%start-companion.bat"
) else (
  echo The companion server is already running.
)

pause
endlocal
