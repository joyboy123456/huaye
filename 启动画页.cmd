@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Node.js 22.14+ is required. Please install Node.js LTS from https://nodejs.org/
 pause
 exit /b 1
)
node "start.mjs" --open
if errorlevel 1 pause
