#requires -Version 7.7
<#
.SYNOPSIS
    Unattended bootstrap for the Repeaters build.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.42.0+ available, and imports it.
#>
param (
)

begin {

    & "$PSScriptRoot\ensuretoolchain.ps1"

    Import-Module -Name "$PSScriptRoot\deployment.psm1" -Force -DisableNameChecking
    Import-Module -Name "$PSScriptRoot\build.psm1" -Force -DisableNameChecking

    Set-Location "$PSScriptRoot\.."

    Clear-Host

    build -?
}
