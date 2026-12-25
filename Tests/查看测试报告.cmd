@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>nul
if errorlevel 1 (
    echo 请先安装 Node.js 22.12 或更高版本。
    pause
    exit /b 1
)
node.exe run.cjs report
set "result=%errorlevel%"
if "%result%"=="0" (
    start "" "%~dp0Reports\index.html"
    exit /b 0
)
pause
exit /b %result%
