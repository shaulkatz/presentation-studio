@echo off
title Presentation Studio Companion - Update
cd /d "%~dp0"
if not exist "server.js" (echo server.js was not found next to this updater. & echo Put update-companion.bat inside the companion folder and run it again. & pause & exit /b 1)
set "TMPDIR=%TEMP%\ps-companion-update-%RANDOM%-%RANDOM%"
set "TMPDIR_ZIP=%TMPDIR%\studio.zip"
mkdir "%TMPDIR%" 2>nul
echo Downloading the latest studio and companion from GitHub...
curl.exe -L --fail -o "%TMPDIR%\studio.zip" "https://github.com/shaulkatz/presentation-studio/archive/refs/heads/main.zip"
if errorlevel 1 powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/shaulkatz/presentation-studio/archive/refs/heads/main.zip' -OutFile $env:TMPDIR_ZIP"
if not exist "%TMPDIR%\studio.zip" (echo Download failed. Nothing was changed. Check your internet connection and run again. & rmdir /s /q "%TMPDIR%" 2>nul & pause & exit /b 1)
tar.exe -xf "%TMPDIR%\studio.zip" -C "%TMPDIR%"
if errorlevel 1 powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Path $env:TMPDIR_ZIP -DestinationPath $env:TMPDIR -Force"
set "NEWROOT=%TMPDIR%\presentation-studio-main"
set "NEW=%NEWROOT%\companion"
if not exist "%NEW%\server.js" (echo The download did not contain companion\server.js. Nothing was changed. & rmdir /s /q "%TMPDIR%" 2>nul & pause & exit /b 1)
node --check "%NEW%\server.js"
if errorlevel 1 (echo Node.js was not found, or the downloaded server.js failed its syntax check. Nothing was changed. & echo Install Node.js 18 or newer from https://nodejs.org and run again. & rmdir /s /q "%TMPDIR%" 2>nul & pause & exit /b 1)
set "NEW_SERVER=%NEW%\server.js"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$m = [regex]::Match((Get-Content -Raw $env:NEW_SERVER), 'COMPANION_VERSION\s*=\s*(\d+)'); if ($m.Success) { Write-Host ('Downloaded companion version ' + $m.Groups[1].Value + '.') }"
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%i"
if not defined STAMP set "STAMP=%RANDOM%-%RANDOM%"
mkdir "backup-%STAMP%" 2>nul
for %%F in (server.js supervisor.js start-companion.bat install-autostart.bat uninstall-autostart.bat README.md cloudflare-worker.js wrangler.toml.example) do if exist "%%F" copy /y "%%F" "backup-%STAMP%\%%F" >nul
echo Current files backed up to backup-%STAMP%
echo Stopping the old companion server...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -LocalPort 17321 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_.OwningProcess) -ErrorAction SilentlyContinue; Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue; if ($p) { $par = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $p.ParentProcessId) -ErrorAction SilentlyContinue; if ($par -and $par.Name -eq 'cmd.exe' -and $par.CommandLine -like '*start-companion*') { Stop-Process -Id $par.ProcessId -Force -ErrorAction SilentlyContinue } } }"
ping -n 2 127.0.0.1 >nul
for %%F in (server.js supervisor.js start-companion.bat install-autostart.bat uninstall-autostart.bat README.md cloudflare-worker.js wrangler.toml.example) do if exist "%NEW%\%%F" copy /y "%NEW%\%%F" "%%F" >nul
rem Also refresh the studio files next to companion. Updating only
rem companion left an old studio copy for the phone: squeezed
rem desktop layout and no pairing screen.
if exist "..\index.html" if exist "%NEWROOT%\index.html" (
  echo Updating the studio files next to companion...
  mkdir "backup-%STAMP%\studio" 2>nul
  copy /y "..\index.html" "backup-%STAMP%\studio\index.html" >nul
  if exist "..\manifest.webmanifest" copy /y "..\manifest.webmanifest" "backup-%STAMP%\studio\manifest.webmanifest" >nul
  if exist "..\icon.svg" copy /y "..\icon.svg" "backup-%STAMP%\studio\icon.svg" >nul
  if exist "..\sw.js" copy /y "..\sw.js" "backup-%STAMP%\studio\sw.js" >nul
  xcopy /e /i /y /q "..\js" "backup-%STAMP%\studio\js" >nul
  xcopy /e /i /y /q "..\css" "backup-%STAMP%\studio\css" >nul
  copy /y "%NEWROOT%\index.html" "..\index.html" >nul
  if exist "%NEWROOT%\manifest.webmanifest" copy /y "%NEWROOT%\manifest.webmanifest" "..\manifest.webmanifest" >nul
  if exist "%NEWROOT%\icon.svg" copy /y "%NEWROOT%\icon.svg" "..\icon.svg" >nul
  if exist "%NEWROOT%\sw.js" copy /y "%NEWROOT%\sw.js" "..\sw.js" >nul
  xcopy /e /i /y /q "%NEWROOT%\js" "..\js" >nul
  xcopy /e /i /y /q "%NEWROOT%\css" "..\css" >nul
  echo Studio files updated.
)
echo Companion files updated. Starting the new server minimized...
start /min "" "start-companion.bat"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ok = $false; for ($i = 0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 750; try { $h = Invoke-RestMethod -Uri 'http://127.0.0.1:17321/health' -TimeoutSec 3; if ($h.version) { Write-Host ('Done. Companion version ' + $h.version + ' is running.'); $ok = $true; break } } catch {} }; if (-not $ok) { Write-Host 'Files were updated, but the server did not answer yet.'; Write-Host 'Open start-companion.bat in this folder and check its window.'; exit 1 }"
if not errorlevel 1 echo Now hard-refresh the studio with Ctrl+Shift+R.
rmdir /s /q "%TMPDIR%" 2>nul
pause
