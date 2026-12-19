#requires -Version 7.7
<#
.SYNOPSIS
    Runs the Repeaters build with the given arguments.
#>
& "$PSScriptRoot\ensuretoolchain.ps1"

Import-Module -Name "$PSScriptRoot\deployment.psm1" -Force -DisableNameChecking
Import-Module -Name "$PSScriptRoot\build.psm1" -Force -DisableNameChecking

$arguments = $args | Microsoft.PowerShell.Core\ForEach-Object {
    if ($_ -match '^-[A-Za-z][A-Za-z0-9_]*$') { $_ }
    else { "'" + ($_ -replace "'", "''") + "'" }
}

Microsoft.PowerShell.Utility\Invoke-Expression ("build " + ($arguments -join ' '))
