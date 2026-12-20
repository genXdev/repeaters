# CustomPowerShellPlugin: 8_Deployment hook (in-process).
# Deploys the APRS server with the selected deployment profile transport.
param($State, $PluginConfiguration)

$ErrorActionPreference = 'Stop'

$solutionRoot = [string]$State.ProjectConfiguration.SolutionRootFolder
$projectRoot = [string]$State.ProjectConfiguration.ProjectRootFolder
$nonInteractive = $env:REPEATERS_DEPLOY_NONINTERACTIVE -eq '1'

Import-Module (Join-Path $solutionRoot 'buildscripts/deployment.psm1') -Force -DisableNameChecking
Set-DeploymentVerboseState -State $State

$resolved = Resolve-DeploymentProfile `
    -Deploy `
    -AllowWizard:$true `
    -NonInteractive:$nonInteractive `
    -WorkspaceRoot $solutionRoot

if ($null -eq $resolved) {
    throw 'No deployment profile selected.'
}

$profileName = $resolved.Name
$profileData = $resolved.Definition

$aprsSection = $null
if ($profileData -is [System.Collections.IDictionary] -and $profileData.Contains('AprsServer')) {
    $aprsSection = $profileData['AprsServer']
}
$deploySettings = $null
if ($aprsSection -is [System.Collections.IDictionary] -and $aprsSection.Contains('Deploy')) {
    $deploySettings = $aprsSection['Deploy']
}

if ($null -eq $deploySettings) {
    Write-Information ("Deployment profile '{0}' has no AprsServer.Deploy section; APRS deployment skipped." -f $profileName)
    return
}

$transport = [string]$deploySettings['Transport']
if ([string]::IsNullOrWhiteSpace($transport)) { $transport = 'None' }
Write-DeploymentVerbose ("aprsserver: profile '{0}', transport {1}" -f $profileName, $transport)

switch ($transport.ToLowerInvariant()) {
    'none' {
        Write-Information ("Deployment profile '{0}': APRS transport None; deployment skipped." -f $profileName)
        return
    }
    'openssh' {
        Invoke-DeploymentAprsServerOpenSshTransport `
            -DeploySettings $deploySettings `
            -ProjectRoot $projectRoot `
            -ProfileName $profileName `
            -NonInteractive:$nonInteractive
        return
    }
    'custom' {
        Invoke-DeploymentTransport `
            -DeploySettings $deploySettings `
            -SourcePath $projectRoot `
            -ProjectName 'aprsserver' `
            -ProfileName $profileName `
            -Optimized:([bool]$State.ProjectConfiguration.Optimize) `
            -NonInteractive:$nonInteractive
        return
    }
    default {
        throw ("Deployment profile '{0}': APRS transport '{1}' is not supported. Use None, OpenSsh, or Custom." -f $profileName, $transport)
    }
}
