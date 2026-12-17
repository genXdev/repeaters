@echo off
setlocal EnableExtensions

rem Unattended-capable optimized build entry point.

set "SCRIPT_DIR=%~dp0"
set "TOOLCHAIN_CMD=%SCRIPT_DIR%buildscripts\ensuretoolchain.cmd"

if not exist "%TOOLCHAIN_CMD%" (
    echo [make.cmd] ERROR: Missing "%TOOLCHAIN_CMD%".
    exit /b 1
)

call "%TOOLCHAIN_CMD%" build.ps1 -Optimized %*
exit /b %ERRORLEVEL%
