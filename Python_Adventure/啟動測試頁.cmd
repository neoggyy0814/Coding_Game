@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Please install Node.js LTS from https://nodejs.org & pause & exit /b 1)
node tools\start.mjs || pause
