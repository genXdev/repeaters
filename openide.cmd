@echo off
setlocal EnableExtensions

rem Open the solution in Visual Studio Code.

set "SCRIPT_DIR=%~dp0"
set "TOOLCHAIN_CMD=%SCRIPT_DIR%buildscripts\ensuretoolchain.cmd"

if not exist "%TOOLCHAIN_CMD%" (
    echo [openide.cmd] ERROR: Missing "%TOOLCHAIN_CMD%".
    exit /b 1
)

call "%TOOLCHAIN_CMD%" ensureVsCode.ps1 %*
exit /b %ERRORLEVEL%
