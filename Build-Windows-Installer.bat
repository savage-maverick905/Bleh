@echo off
title OBLIVION - Build Windows .exe Installer
cd /d "%~dp0"

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed on this PC.
    echo Please download and install Node.js LTS from https://nodejs.org first.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo Installing dependencies first...
    call npm install
)

echo Building standalone Windows installer (.exe)...
call npm run dist
echo.
echo Done! Check the "dist" folder for your OBLIVION Setup .exe installer.
pause
