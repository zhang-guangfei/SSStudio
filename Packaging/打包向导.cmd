@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
node cli.cjs %*
set "status=%errorlevel%"
popd
if "%~1"=="" pause
exit /b %status%
