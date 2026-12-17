@echo off
setlocal EnableExtensions

rem Interactive CLI help entry point.

set "SCRIPT_DIR=%~dp0"
set "TOOLCHAIN_CMD=%SCRIPT_DIR%buildscripts\ensuretoolchain.cmd"

if not exist "%TOOLCHAIN_CMD%" (
    echo [opencli.cmd] ERROR: Missing "%TOOLCHAIN_CMD%".
    exit /b 1
)

call "%TOOLCHAIN_CMD%" cli.ps1 -NoExit
exit /b %ERRORLEVEL%
