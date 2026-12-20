@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci
if errorlevel 1 goto failed
call npm run setup
if errorlevel 1 goto failed
node src\server.js --open
if not errorlevel 1 exit /b
:failed
pause
