@echo off
setlocal
title VoxGate - Classroom setup
cd /d "%~dp0" || exit /b 1
if exist "%~dp0bin\node.exe" set "PATH=%~dp0bin;%PATH%"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS and follow SETUP.md first.
  pause
  exit /b 1
)
node.exe ptt-backend\setup.js --open
if errorlevel 1 (
  echo See SETUP.md for troubleshooting.
  pause
  exit /b 1
)
endlocal
