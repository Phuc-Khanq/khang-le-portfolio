@echo off
rem ===========================================================
rem  See the whole new site (home page + museum) on this PC.
rem  Double-click this file. It opens http://localhost:4173/
rem  Nothing is published. Close this window to stop.
rem ===========================================================
cd /d "%~dp0home3d"

echo.
echo   Getting the site ready (a few seconds if something changed) ...
echo.
call node tools\join.mjs --if-older

echo.
echo   Your site: http://localhost:4173/
echo   Close this window to stop.
echo.
start "" /b cmd /c "timeout /t 2 >nul & start http://localhost:4173/"
node tools\serve.mjs 4173 --site

echo.
echo   Server stopped. If it says the address is in use, the site is already open in another window.
pause >nul
