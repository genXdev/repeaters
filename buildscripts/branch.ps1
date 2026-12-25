#requires -Version 7.7
<#
.SYNOPSIS
    Runs a Repeaters branch helper with the toolchain loaded.
#>
param (
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('New-Branch', 'Publish-Branch', 'Cleanup-Branch')]
    [string] $Command
)

& "$PSScriptRoot\ensuretoolchain.ps1"

Import-Module -Name "$PSScriptRoot\build.psm1" -Force -DisableNameChecking

Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')

& $Command
