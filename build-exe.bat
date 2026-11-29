@echo off
chcp 65001 >nul
echo ======================================================
echo   ExileForge — Сборка автономного ExileForge.exe
echo ======================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [Ошибка] Node.js не найден. Установите Node.js 22+ с https://nodejs.org
  pause
  exit /b 1
)

echo [1/3] Установка зависимостей...
call npm install
if %errorlevel% neq 0 (
  echo [Ошибка] Не удалось выполнить npm install.
  pause
  exit /b 1
)

echo.
echo [2/3] Сборка фронтенда, сервера и ExileForge.exe...
call npm run electron:build:win
if %errorlevel% neq 0 (
  echo [Ошибка] Сборка ExileForge.exe завершилась с ошибкой.
  pause
  exit /b 1
)

echo.
echo ======================================================
echo   Готово! Файл создан: release\ExileForge.exe
echo ======================================================
explorer release
pause
