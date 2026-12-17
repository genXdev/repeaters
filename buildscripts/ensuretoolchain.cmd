@echo off
setlocal EnableExtensions

rem Repeaters build entry point. Safe for unattended use (CI agents and manual runs).

set "SCRIPT_DIR=%~dp0"
set "TARGET_SCRIPT=%~1"
if not defined TARGET_SCRIPT (
    echo [ensuretoolchain.cmd] ERROR: Specify a PowerShell script in the buildscripts folder.
    exit /b 1
)
set "BUILD_PS1=%SCRIPT_DIR%%TARGET_SCRIPT%"
set "MIN_PWSH_VERSION=7.7.0"
set "PWSH="
set "PWSH_OK="
set "PWSH_VERSION="

if not exist "%BUILD_PS1%" (
    echo [ensuretoolchain.cmd] ERROR: Missing "%BUILD_PS1%".
    exit /b 1
)

shift
set "PWSH_NOEXIT="
if /i "%~1"=="-NoExit" (
    set "PWSH_NOEXIT=-NoExit"
    shift
)

set "SCRIPT_ARGS="
:collect_script_args
if "%~1"=="" goto :script_args_collected
set SCRIPT_ARGS=%SCRIPT_ARGS% %1
shift
goto :collect_script_args
:script_args_collected

rem --- 0) Require Windows 10+ x64 ---
if /i not "%PROCESSOR_ARCHITECTURE%"=="AMD64" if /i not "%PROCESSOR_ARCHITEW6432%"=="AMD64" goto :unsupported_windows

set "WIN_MAJOR="
for /f "tokens=2,3" %%A in ('reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion" /v CurrentMajorVersionNumber 2^>nul') do (
    if /i "%%A"=="REG_DWORD" set "WIN_MAJOR=%%B"
)
if not defined WIN_MAJOR goto :unsupported_windows
set /a "WIN_MAJOR_NUM=%WIN_MAJOR%" 2>nul
if not defined WIN_MAJOR_NUM goto :unsupported_windows
if %WIN_MAJOR_NUM% LSS 10 goto :unsupported_windows

rem --- 1) Ensure PowerShell 7.7.0+ ---
call :find_pwsh
if defined PWSH call :is_pwsh_ok
if defined PWSH_OK goto :run_build

call :install_pwsh
call :find_pwsh
if not defined PWSH goto :pwsh_failed
call :is_pwsh_ok
if not defined PWSH_OK goto :pwsh_failed
goto :run_build

:unsupported_windows
echo [ensuretoolchain.cmd] ERROR: This build requires 64-bit Windows 10 or newer.
exit /b 1

:pwsh_failed
echo [ensuretoolchain.cmd] ERROR: PowerShell %MIN_PWSH_VERSION% or newer is required but could not be installed or located.
exit /b 1

:run_build
for %%I in ("%PWSH%") do set "PWSH_DIR=%%~dpI"
set "PATH=%PWSH_DIR%;%PATH%"
echo [ensuretoolchain.cmd] Using PowerShell %PWSH_VERSION%: "%PWSH%"
"%PWSH%" -NoProfile -NoLogo -MTA %PWSH_NOEXIT% -ExecutionPolicy Bypass -File "%BUILD_PS1%"%SCRIPT_ARGS%
set "EXIT_CODE=%ERRORLEVEL%"
exit /b %EXIT_CODE%

rem --- helpers ---

:find_pwsh
set "PWSH="
if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" set "PWSH=%ProgramFiles%\PowerShell\7\pwsh.exe"
if not defined PWSH if exist "%LOCALAPPDATA%\Programs\PowerShell\7\pwsh.exe" set "PWSH=%LOCALAPPDATA%\Programs\PowerShell\7\pwsh.exe"
if defined PWSH exit /b 0
for /f "delims=" %%A in ('where pwsh 2^>nul') do if not defined PWSH set "PWSH=%%A"
exit /b 0

:is_pwsh_ok
set "PWSH_OK="
set "PWSH_VERSION="
if not defined PWSH exit /b 0
set "PWSH_VER_FILE=%TEMP%\repeaters-pwsh-version-%RANDOM%.txt"
"%PWSH%" -NoProfile -NonInteractive -Command "$PSVersionTable.PSVersion.ToString()" > "%PWSH_VER_FILE%" 2>nul
if not exist "%PWSH_VER_FILE%" exit /b 0
set /p PWSH_VERSION=<"%PWSH_VER_FILE%"
del /f /q "%PWSH_VER_FILE%" >nul 2>&1
if not defined PWSH_VERSION exit /b 0
"%PWSH%" -NoProfile -NonInteractive -Command "if ([version]'%PWSH_VERSION%' -lt [version]'%MIN_PWSH_VERSION%') { exit 1 }" >nul 2>&1
if not errorlevel 1 set "PWSH_OK=1"
exit /b 0

:download_file
rem Inputs: DL_URL, DL_OUT. Returns errorlevel 0 on success.
set "DL_OK="
where curl.exe >nul 2>&1
if errorlevel 1 goto :download_file_ps
curl.exe -fsSL --retry 3 --retry-delay 2 --connect-timeout 30 -o "%DL_OUT%" "%DL_URL%"
if errorlevel 1 goto :download_file_ps
if exist "%DL_OUT%" set "DL_OK=1"
if defined DL_OK exit /b 0
:download_file_ps
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri '%DL_URL%' -OutFile '%DL_OUT%' -UseBasicParsing"
if errorlevel 1 exit /b 1
if not exist "%DL_OUT%" exit /b 1
exit /b 0

:install_pwsh
echo [ensuretoolchain.cmd] PowerShell %MIN_PWSH_VERSION%+ was not found. Installing PowerShell %MIN_PWSH_VERSION%...
set "PWSH_BASE_URL=https://github.com/PowerShell/PowerShell/releases/download/v%MIN_PWSH_VERSION%/PowerShell-%MIN_PWSH_VERSION%-win-x64"
net session >nul 2>&1
if errorlevel 1 (
    call :install_pwsh_zip
) else (
    call :install_pwsh_msi
)
exit /b %ERRORLEVEL%

:install_pwsh_msi
set "PWSH_MSI=%TEMP%\PowerShell-%MIN_PWSH_VERSION%-win-x64.msi"
set "DL_URL=%PWSH_BASE_URL%.msi"
set "DL_OUT=%PWSH_MSI%"
echo [ensuretoolchain.cmd] Downloading "%DL_URL%"
call :download_file
if errorlevel 1 (
    call :install_pwsh_zip
    exit /b
)
echo [ensuretoolchain.cmd] Installing PowerShell MSI...
start "" /wait msiexec /i "%PWSH_MSI%" /qn /norestart ADD_PATH=1
del /f /q "%PWSH_MSI%" >nul 2>&1
if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" exit /b 0
call :install_pwsh_zip
exit /b

:install_pwsh_zip
set "PWSH_ZIP=%TEMP%\PowerShell-%MIN_PWSH_VERSION%-win-x64.zip"
set "PWSH_DEST=%LOCALAPPDATA%\Programs\PowerShell\7"
set "DL_URL=%PWSH_BASE_URL%.zip"
set "DL_OUT=%PWSH_ZIP%"
echo [ensuretoolchain.cmd] Downloading "%DL_URL%"
call :download_file
if errorlevel 1 goto :install_pwsh_zip_failed
if exist "%PWSH_DEST%" rmdir /s /q "%PWSH_DEST%" >nul 2>&1
mkdir "%PWSH_DEST%" >nul 2>&1
echo [ensuretoolchain.cmd] Extracting PowerShell to "%PWSH_DEST%"...
where tar.exe >nul 2>&1
if errorlevel 1 goto :extract_pwsh_ps
tar.exe -xf "%PWSH_ZIP%" -C "%PWSH_DEST%"
if not errorlevel 1 goto :extract_pwsh_done
:extract_pwsh_ps
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('%PWSH_ZIP%', '%PWSH_DEST%')"
:extract_pwsh_done
del /f /q "%PWSH_ZIP%" >nul 2>&1
if not exist "%PWSH_DEST%\pwsh.exe" goto :install_pwsh_zip_failed
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$d='%PWSH_DEST%'; $p=[Environment]::GetEnvironmentVariable('Path','User'); $parts=@($p -split ';' | Where-Object { $_ }); if (-not ($parts | Where-Object { $_.TrimEnd('\') -ieq $d })) { [Environment]::SetEnvironmentVariable('Path', (($parts + $d) -join ';'), 'User') }"
exit /b 0

:install_pwsh_zip_failed
del /f /q "%PWSH_ZIP%" >nul 2>&1
echo [ensuretoolchain.cmd] ERROR: Failed to install PowerShell from ZIP.
exit /b 1