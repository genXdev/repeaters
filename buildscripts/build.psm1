function build {
    #requires -Version 7.7
    <#
.SYNOPSIS
    Builds and optionally deploys the Repeaters PWA projects.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.43.0 available, prepares the working project
    configurations, and invokes Build-PWAProject. Deployment profiles and
    deployment are handled by the GenXdev.PWA DeploymentPlugin.
#>
    param (
        [Parameter(Mandatory = $false, Position = 0)]
        [string[]]$Project = @("*"),
        [switch]$Force,
        [switch]$Deploy,
        [Parameter(Mandatory = $false, Position = 1)]
        [string]$DeployProfile,
        [switch]$ChangeDeployProfile,
        [switch]$NonInteractive,
        [switch]$ShowToolCalls,
        [switch]$KeepProjectsBased
    )

    begin {

        Push-Location "$PSScriptRoot\.."
    }

    end {
        $workspaceRoot = [IO.Path]::GetFullPath("$PSScriptRoot\..")
        $failureMessage = $null
        $isBuildFailure = $false
        $verboseRequested = $PSBoundParameters.ContainsKey('Verbose') -and [bool]$PSBoundParameters['Verbose']
        if (-not $verboseRequested -and $VerbosePreference -notin @('SilentlyContinue', 'Ignore')) {
            $verboseRequested = $true
        }
        $VerbosePreference = 'SilentlyContinue'

        try {
            $projectsRoot = Join-Path $workspaceRoot 'projects'
            if (Test-Path -LiteralPath $projectsRoot -PathType Container) {
                foreach ($projectDirectory in @(Get-ChildItem -LiteralPath $projectsRoot -Directory)) {
                    $selected = $false
                    foreach ($pattern in @($Project)) {
                        if ($projectDirectory.Name -like $pattern) { $selected = $true; break }
                    }
                    if (-not $selected) { continue }

                    $defaultPwaPath = Join-Path $projectDirectory.FullName '.defaults-config/.PWA-configuration.json'
                    if (Test-Path -LiteralPath $defaultPwaPath -PathType Leaf) {
                        Copy-Item -LiteralPath $defaultPwaPath `
                            -Destination (Join-Path $projectDirectory.FullName '.PWA-configuration.json') -Force
                    }

                    $defaultRegistryPath = Join-Path $projectDirectory.FullName '.defaults-config/repeaters.json'
                    if (Test-Path -LiteralPath $defaultRegistryPath -PathType Leaf) {
                        Copy-Item -LiteralPath $defaultRegistryPath `
                            -Destination (Join-Path $projectDirectory.FullName 'repeaters.json') -Force
                    }
                }
            }

            $projectsDir = GenXdev\Expand-Path ".\Projects\"
            $configs = @(
                GenXdev\Find-Item @($Project | Microsoft.PowerShell.Core\ForEach-Object { "$projectsDir\$_\.PWA-configuration.json" }) -PassThru -NoRecurse |
                    Microsoft.PowerShell.Core\ForEach-Object FullName
            )

            $params = GenXdev\Copy-IdenticalParamValues `
                -BoundParameters $PSBoundParameters `
                -FunctionName 'GenXdev.PWA\Build-PWAProject'
            $params.Remove('Verbose')
            if ($verboseRequested) { $params['Verbose'] = $true }
            if (-not $Deploy) {
                $params['Optimized'] = $true
            }

            $manageOnly = $ChangeDeployProfile -and -not $Deploy
            try {
                GenXdev.PWA\Build-PWAProject @params -Name $configs -ErrorAction Stop

                if ($manageOnly) {
                    Set-Location $workspaceRoot
                }
                else {
                    if ($Deploy) {
                        Write-Information "PWA projects deployed successfully."
                    }
                    else {
                        Write-Information "PWA projects built successfully."
                    }

                    Set-Location $workspaceRoot

                    if (Test-Path -LiteralPath (Join-Path $workspaceRoot 'build')) {
                        Get-ChildItem -LiteralPath (Join-Path $workspaceRoot 'build')
                    }
                }
            }
            catch {
                $failureMessage = $_.Exception.Message
                $isBuildFailure = $true
            }
        }
        catch {
            $failureMessage = $_.Exception.Message
        }
        finally {
            if ((Get-Location).Path -ne $workspaceRoot) {
                Set-Location $workspaceRoot -ErrorAction SilentlyContinue
            }
        }

        if ($null -ne $failureMessage) {
            if ($isBuildFailure) {
                Write-Information "There were built errors."
                Microsoft.PowerShell.Utility\Write-Error "Error building PWA projects: $failureMessage" -ErrorAction Stop
            }
            else {
                Microsoft.PowerShell.Utility\Write-Error $failureMessage -ErrorAction Stop
            }
        }
    }
}
