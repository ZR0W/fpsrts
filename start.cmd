@echo off
title Squad Command server
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.18 or newer is needed: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo First run: downloading the three libraries the game uses...
  call npm ci --omit=dev || (pause & exit /b 1)
)
call npm run --silent build || (pause & exit /b 1)
node server/main.ts --open %*
pause
