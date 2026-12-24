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
set "PWSH_FALLBACK="

rem Internal elevation helper mode: install PowerShell 7 into Program Files.
if /i "%~1"=="--install-pwsh-elevated" goto :install_pwsh_elevated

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
if defined PWSH_OK goto :run_build

call :install_pwsh
if not defined PWSH_OK call :find_pwsh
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
if defined PWSH_FALLBACK set "REPEATERS_PWSH_FALLBACK=1"
if not defined PWSH_FALLBACK set "REPEATERS_PWSH_FALLBACK="
echo [ensuretoolchain.cmd] Using PowerShell %PWSH_VERSION%: "%PWSH%"
"%PWSH%" -NoProfile -NoLogo -MTA %PWSH_NOEXIT% -ExecutionPolicy Bypass -File "%BUILD_PS1%"%SCRIPT_ARGS%
set "EXIT_CODE=%ERRORLEVEL%"
exit /b %EXIT_CODE%

rem --- helpers ---

:find_pwsh
set "PWSH="
set "PWSH_OK="
set "PWSH_VERSION="
call :consider_pwsh "%ProgramFiles%\PowerShell\7\pwsh.exe"
exit /b 0

:consider_pwsh
if not exist "%~1" exit /b 0
set "PWSH=%~1"
call :is_pwsh_ok
if defined PWSH_OK exit /b 0
set "PWSH="
set "PWSH_VERSION="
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
set "PWSH_DEST=%ProgramFiles%\PowerShell\7"
call :is_pwsh_dest_in_use
if defined PWSH_DEST_IN_USE goto :install_pwsh_fallback
call :is_elevated
if defined IS_ELEVATED goto :install_pwsh_direct
call :elevate_pwsh_install
if errorlevel 1 goto :elevation_failed
goto :install_pwsh_finish
:install_pwsh_direct
call :download_extract_pwsh
if errorlevel 1 exit /b 1
:install_pwsh_finish
call :register_pwsh_path
exit /b 0

:install_pwsh_fallback
set "PWSH_FALLBACK=1"
set "PWSH_DEST=%LOCALAPPDATA%\Programs\PowerShell\repeaters-%MIN_PWSH_VERSION%"
echo [ensuretoolchain.cmd] The Program Files PowerShell installation is in use; installing PowerShell %MIN_PWSH_VERSION% to "%PWSH_DEST%"...
if exist "%PWSH_DEST%\pwsh.exe" call :consider_pwsh "%PWSH_DEST%\pwsh.exe"
if defined PWSH_OK exit /b 0
call :download_extract_pwsh
if errorlevel 1 exit /b 1
call :consider_pwsh "%PWSH_DEST%\pwsh.exe"
if not defined PWSH_OK exit /b 1
exit /b 0

:is_pwsh_dest_in_use
set "PWSH_DEST_IN_USE="
set "CHECK_PWSH_DEST=%PWSH_DEST%"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$dest=($env:CHECK_PWSH_DEST).TrimEnd('\') + '\'; $inUse=$false; foreach($process in @(Get-Process -Name pwsh -ErrorAction SilentlyContinue)){ try { $path=$process.Path } catch { $path=$null }; if ($path -and $path.StartsWith($dest, [System.StringComparison]::OrdinalIgnoreCase)) { $inUse=$true; break } }; if ($inUse) { exit 1 }" >nul 2>&1
if errorlevel 1 set "PWSH_DEST_IN_USE=1"
exit /b 0

:install_pwsh_elevated
set "PWSH_DEST=%ProgramFiles%\PowerShell\7"
call :download_extract_pwsh
exit /b %ERRORLEVEL%

:download_extract_pwsh
set "PWSH_BASE_URL=https://github.com/PowerShell/PowerShell/releases/download/v%MIN_PWSH_VERSION%/PowerShell-%MIN_PWSH_VERSION%-win-x64"
set "PWSH_ZIP=%TEMP%\PowerShell-%MIN_PWSH_VERSION%-win-x64.zip"
set "DL_URL=%PWSH_BASE_URL%.zip"
set "DL_OUT=%PWSH_ZIP%"
echo [ensuretoolchain.cmd] Downloading "%DL_URL%"
call :download_file
if errorlevel 1 goto :download_extract_pwsh_failed
if exist "%PWSH_DEST%" rmdir /s /q "%PWSH_DEST%" >nul 2>&1
mkdir "%PWSH_DEST%" >nul 2>&1
if not exist "%PWSH_DEST%" goto :download_extract_pwsh_failed
echo [ensuretoolchain.cmd] Extracting PowerShell to "%PWSH_DEST%"...
where tar.exe >nul 2>&1
if errorlevel 1 goto :extract_pwsh_ps
tar.exe -xf "%PWSH_ZIP%" -C "%PWSH_DEST%"
if not errorlevel 1 goto :extract_pwsh_done
:extract_pwsh_ps
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('%PWSH_ZIP%', '%PWSH_DEST%')"
:extract_pwsh_done
del /f /q "%PWSH_ZIP%" >nul 2>&1
if not exist "%PWSH_DEST%\pwsh.exe" goto :download_extract_pwsh_failed
exit /b 0

:download_extract_pwsh_failed
del /f /q "%PWSH_ZIP%" >nul 2>&1
echo [ensuretoolchain.cmd] ERROR: Failed to install PowerShell to "%PWSH_DEST%".
exit /b 1

:register_pwsh_path
if not exist "%PWSH_DEST%\pwsh.exe" exit /b 0
"%PWSH_DEST%\pwsh.exe" -NoProfile -NonInteractive -Command "$d='%PWSH_DEST%'; $dn=$d.TrimEnd('\'); $p=[Environment]::GetEnvironmentVariable('Path','User'); $parts=@($p -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ine $dn) }); $updated=((@($d) + $parts) -join ';'); if ($updated -cne $p) { [Environment]::SetEnvironmentVariable('Path', $updated, 'User') }"
exit /b 0

:is_elevated
set "IS_ELEVATED="
fltmc >nul 2>&1
if not errorlevel 1 set "IS_ELEVATED=1"
exit /b 0

:find_elevator
set "ELEVATOR="
if exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" set "ELEVATOR=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if defined ELEVATOR exit /b 0
for /f "delims=" %%A in ('where powershell.exe 2^>nul') do (
    if not defined ELEVATOR set "ELEVATOR=%%~A"
)
if defined ELEVATOR exit /b 0
if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" set "ELEVATOR=%ProgramFiles%\PowerShell\7\pwsh.exe"
if defined ELEVATOR exit /b 0
if exist "%LOCALAPPDATA%\Programs\PowerShell\7\pwsh.exe" set "ELEVATOR=%LOCALAPPDATA%\Programs\PowerShell\7\pwsh.exe"
if defined ELEVATOR exit /b 0
for /f "delims=" %%A in ('where pwsh.exe 2^>nul') do (
    if not defined ELEVATOR set "ELEVATOR=%%~A"
)
exit /b 0

:elevate_pwsh_install
call :find_elevator
if not defined ELEVATOR exit /b 1
"%ELEVATOR%" -NoProfile -ExecutionPolicy Bypass -Command "$p = Start-Process -FilePath $env:ComSpec -ArgumentList ('/c \"\"' + '%~f0' + '\" --install-pwsh-elevated\"') -Verb RunAs -WindowStyle Minimized -Wait -PassThru -ErrorAction SilentlyContinue; if ($p) { exit $p.ExitCode } else { exit 1 }"
exit /b %ERRORLEVEL%

:elevation_failed
cls
echo.
echo Since this is the first time you run this script, you need to run it elevated.
echo.
echo Right-click this script or command file and choose "Run as administrator",
echo or start an elevated terminal and run the command again.
echo.
pause
exit /b 1