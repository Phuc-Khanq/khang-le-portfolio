@echo off
REM ===========================================================
REM  Preview the NEW site (version 2). Double-click this file.
REM  It opens http://localhost:5174 in your browser.
REM  Your live site is not touched. Close this window to stop.
REM ===========================================================

cd /d "%~dp0new-site"

echo.
echo   Starting the new site at http://localhost:5174
echo   Close this window to stop.
echo.

start "" /b cmd /c "timeout /t 2 >nul && start http://localhost:5174"

node tools/dev.mjs

echo.
echo   Server stopped. Press any key to close.
pause >nul
