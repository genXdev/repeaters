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
        [Parameter(Mandatory = $false, Position = 0)]
        [string[]]$Project = @("*"),
        [switch]$Force,
        [switch]$Deploy,
        [Parameter(Mandatory = $false, Position = 1)]
        [string]$DeployProfile,
        [switch]$ChangeDeployProfile,
        [switch]$NonInteractive,
        [switch]$ShowToolCalls
    )

    begin {

        Push-Location "$PSScriptRoot\.."
    }

    end {
        Microsoft.PowerShell.Management\Get-Process 'iisexpress' -ErrorAction SilentlyContinue | Microsoft.PowerShell.Management\Stop-Process -force

        $workspaceRoot = [IO.Path]::GetFullPath("$PSScriptRoot\..")
        $failureMessage = $null
        $isBuildFailure = $false
        $verboseRequested = $PSBoundParameters.ContainsKey('Verbose') -and [bool]$PSBoundParameters['Verbose']
        if (-not $verboseRequested -and $VerbosePreference -notin @('SilentlyContinue', 'Ignore')) { $verboseRequested = $true }
        $previousDeployVerbose = $env:REPEATERS_DEPLOY_VERBOSE
        if ($verboseRequested) { $env:REPEATERS_DEPLOY_VERBOSE = '1' }
        else { Remove-Item Env:REPEATERS_DEPLOY_VERBOSE -ErrorAction SilentlyContinue }
        $VerbosePreference = 'SilentlyContinue'

        try {
            $buildRequested = $PSBoundParameters.ContainsKey('Deploy')

            if ($ChangeDeployProfile) {
                $DeployProfile = Invoke-DeploymentProfileMenu `
                    -ActiveProfile $DeployProfile `
                    -WorkspaceRoot $workspaceRoot `
                    -NonInteractive:$NonInteractive

                if (-not $buildRequested) {
                    Pop-Location
                    return
                }
            }

            if ($Deploy -and [string]::IsNullOrWhiteSpace($DeployProfile) -and -not $NonInteractive -and [Environment]::UserInteractive) {
                Remove-Item Env:REPEATERS_DEPLOY_PROFILE -ErrorAction SilentlyContinue
            }

            $resolvedProfile = $null
            if (-not [string]::IsNullOrWhiteSpace($DeployProfile)) {
                $resolvedProfile = Resolve-DeploymentProfile `
                    -DeployProfile $DeployProfile `
                    -Deploy:$Deploy `
                    -AllowWizard:$true `
                    -NonInteractive:$NonInteractive `
                    -WorkspaceRoot $workspaceRoot
            }
            elseif ($Deploy) {
                $resolvedProfile = Resolve-DeploymentProfile `
                    -Deploy `
                    -AllowWizard:$true `
                    -NonInteractive:$NonInteractive `
                    -WorkspaceRoot $workspaceRoot
            }
            elseif ($env:REPEATERS_DEPLOY_PROFILE) {
                $resolvedProfile = Resolve-DeploymentProfile `
                    -DeployProfile $env:REPEATERS_DEPLOY_PROFILE `
                    -NonInteractive `
                    -AllowWizard:$false `
                    -WorkspaceRoot $workspaceRoot
            }

            if ($Deploy -and $null -eq $resolvedProfile) {
                throw 'No deployment profile selected for -Deploy.'
            }

            if ($null -ne $resolvedProfile) {
                $env:REPEATERS_DEPLOY_PROFILE = $resolvedProfile.Name
            }
            else {
                Remove-Item Env:REPEATERS_DEPLOY_PROFILE -ErrorAction SilentlyContinue
            }

            $buildOptimized = $true
            if ($Deploy -and $null -ne $resolvedProfile) {
                $buildOptimized = Test-DeploymentProfileOptimized -ProfileData $resolvedProfile.Definition
            }
            Write-DeploymentVerbose ("Build: projects={0}; deploy={1}; profile='{2}'; optimized={3}" -f ($Project -join ','), $Deploy.IsPresent, $(if ($null -ne $resolvedProfile) { $resolvedProfile.Name } else { '' }), $buildOptimized)

            $activeProfileName = if ($null -ne $resolvedProfile) { $resolvedProfile.Name } else { '' }
            $activeProfileData = if ($null -ne $resolvedProfile) { $resolvedProfile.Definition } else { $null }
            Write-DeploymentProjectConfigurations `
                -WorkspaceRoot $workspaceRoot `
                -Projects $Project `
                -ProfileName $activeProfileName `
                -ProfileData $activeProfileData `
                -Optimized:$buildOptimized

            if ($NonInteractive) {
                $env:REPEATERS_DEPLOY_NONINTERACTIVE = '1'
            }
            else {
                Remove-Item Env:REPEATERS_DEPLOY_NONINTERACTIVE -ErrorAction SilentlyContinue
            }

            $projectsDir = GenXdev\Expand-Path ".\Projects\"

            $configs = @(
                GenXdev\Find-Item @($Project | Microsoft.PowerShell.Core\ForEach-Object { "$projectsDir\$_\.PWA-configuration.json" }) -PassThru -NoRecurse | Microsoft.PowerShell.Core\ForEach-Object FullName
            )

            $params = GenXdev\Copy-IdenticalParamValues `
                -BoundParameters $PSBoundParameters `
                -FunctionName 'GenXdev.PWA\Build-PWAProject';
            $params.Remove('Verbose')
            if ($buildOptimized) {
                $params['Optimized'] = $true
            }
            else {
                $params['Unoptimized'] = $true
            }

            try {
                GenXdev.PWA\Build-PWAProject @params -Name $configs -ErrorAction Stop

                if ($deploy) {
                    Write-Information "PWA projects deployed successfully."
                }
                else {
                    Write-Information "PWA projects built successfully."
                }

                Set-Location $workspaceRoot

                Get-ChildItem ".\build"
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
            if ($null -eq $previousDeployVerbose) {
                Remove-Item Env:REPEATERS_DEPLOY_VERBOSE -ErrorAction SilentlyContinue
            }
            else {
                $env:REPEATERS_DEPLOY_VERBOSE = $previousDeployVerbose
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
