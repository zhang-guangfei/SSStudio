@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 22.12 或更新版本。
  pause
  exit /b 1
)
if not exist "node_modules\esbuild\package.json" (
  echo 首次启动，正在安装开发依赖...
  call npm.cmd ci
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络和 Node.js 版本。
    pause
    exit /b 1
  )
)
node dev.cjs --open
if errorlevel 1 (
  pause
  exit /b 1
)
