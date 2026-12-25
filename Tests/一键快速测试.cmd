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
if not exist "..\SSS\node_modules\playwright\package.json" (
    echo 正在安装项目依赖...
    call npm.cmd --prefix "..\SSS" ci
    if errorlevel 1 (
        echo 安装失败。请检查网络和 npm 设置。
        pause
        exit /b 1
    )
)
node.exe run.cjs quick
set "result=%errorlevel%"
if exist "%~dp0Reports\index.html" start "" "%~dp0Reports\index.html"
pause
exit /b %result%
