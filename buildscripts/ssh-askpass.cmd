@echo off
pwsh.exe -NoProfile -NoLogo -NonInteractive -File "%~dp0ssh-askpass.ps1" %*
