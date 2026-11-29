@echo off
cd /d "%~dp0"
echo ======================================================
echo   ExileForge - Building standalone ExileForge.exe
echo ======================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)

echo [1/2] Installing dependencies...
call npm install --legacy-peer-deps
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

echo.
echo [2/2] Building frontend, server, and release\ExileForge.exe...
call npm run electron:build:win
if errorlevel 1 (
  echo [ERROR] Build failed. Check the error output above.
  pause
  exit /b 1
)

echo.
echo ======================================================
echo   Done! File created: release\ExileForge.exe
echo ======================================================
if exist release explorer release
pause
