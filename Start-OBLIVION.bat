@echo off
title OBLIVION - Desktop Media Hub
cd /d "%~dp0"

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed on this PC.
    echo Please download and install Node.js LTS from https://nodejs.org and then run this file again.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo First-time setup: Installing OBLIVION dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] npm install failed. Check your internet connection and try again.
        pause
        exit /b 1
    )
)

echo Launching OBLIVION...
call npm run dev
pause
