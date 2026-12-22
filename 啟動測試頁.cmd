@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci --ignore-scripts || goto :error
if not exist dist\index.html call npm run build || goto :error
call npm run preview -- --open
goto :eof
:error
echo Failed. See ENVIRONMENT.md
pause
