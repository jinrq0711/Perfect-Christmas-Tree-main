@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Perfect Christmas Tree - Phone Preview
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py -3"
if not defined PY goto nopy
%PY% "%~dp0serve.py"
goto end
:nopy
echo.
echo Python not found.
echo Install Python 3 from python.org, or just open index.html in a browser.
echo.
pause
exit /b 1
:end
pause