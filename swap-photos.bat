@echo off
REM ===========================================================
REM  One time only: take the photo-shoot pictures off the site
REM  and off GitHub. They are MOVED (not deleted) into the
REM  next-release folder. Asks you to type YES before it
REM  changes anything on GitHub.
REM ===========================================================

cd /d "%~dp0"

call node tools\swap-photos.mjs

echo.
echo   Press any key to close.
pause >nul
