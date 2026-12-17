function build {
    #requires -Version 7.7
    <#
.SYNOPSIS
    Unattended bootstrap for the Repeaters build.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.41.0+ available, and imports it.
#>
    param (
        [Parameter(Mandatory = $false)]
        [string[]]$Project = @("*"),
        [switch]$Force,
        [switch]$Optimized,
        [switch]$UnOptimized,
        [switch]$Deploy,
        [switch]$ShowToolCalls
    )

    begin {

        & "$PSScriptRoot\ensuretoolchain.ps1"

        Push-Location "$PSScriptRoot\.."
    }

    end {
        Microsoft.PowerShell.Management\Get-Process 'iisexpress' -ErrorAction SilentlyContinue | Microsoft.PowerShell.Management\Stop-Process -force

        $projectsDir = GenXdev\Expand-Path ".\Projects\"

        $configs = @(
            GenXdev\Find-Item @($Project | Microsoft.PowerShell.Core\ForEach-Object { "$projectsDir\$_\.PWA-configuration.json" }) -PassThru -NoRecurse | Microsoft.PowerShell.Core\ForEach-Object FullName
        )

        $params = GenXdev\Copy-IdenticalParamValues `
            -BoundParameters $PSBoundParameters `
            -FunctionName 'GenXdev.PWA\Build-PWAProject';

        try {
            GenXdev.PWA\Build-PWAProject @params -Name $configs -ErrorAction Stop

            if ($deploy) {
                Write-Information "PWA projects deployed successfully."
            }
            else {
                Write-Information "PWA projects built successfully."
            }

            Set-Location "$PSScriptRoot\.."

            Get-ChildItem ".\build"
        }
        catch {

            Write-Information "There were built errors."

            Microsoft.PowerShell.Utility\Write-Error "Error building PWA projects: $($_.Exception.Message)"
            exit 1
        }
    }
}