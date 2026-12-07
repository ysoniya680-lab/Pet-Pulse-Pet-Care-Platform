@echo off
cd /d "%~dp0"
echo Starting Pet Pulse (Backend on port 4000, Frontend on port 3000)...
if not exist "backend\node_modules" (
  echo Installing backend dependencies...
  npm --prefix backend install
)
start "Pet Pulse Backend (4000)" cmd /k "node backend\server.js"
timeout /t 2 /nobreak >nul
start "Pet Pulse Frontend (3000)" cmd /k "node frontend-server.js"
timeout /t 2 /nobreak >nul
start "" "http://localhost:3000/index.html"
echo Pet Pulse is running at http://localhost:3000/index.html
