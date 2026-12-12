# OBLIVION — Windows Desktop Media Hub

## Quick Start on Windows (1-Click Launcher)
1. Install **Node.js LTS** from https://nodejs.org (if not already installed).
2. Extract this ZIP folder anywhere on your PC (e.g., `C:\OBLIVION`).
3. Double-click **`Start-OBLIVION.bat`**.
   - On the first launch, it automatically installs dependencies (`npm install`) and opens the **OBLIVION** desktop window.
4. Plug in your external HDD, click **Select HDD Folder**, and choose your Courses, Movies, or root drive folder.

## Build a Standalone `.exe` Installer
Double-click **`Build-Windows-Installer.bat`** (or run `npm run dist` in PowerShell) to generate a standalone Windows `.exe` installer inside the `dist/` folder.
