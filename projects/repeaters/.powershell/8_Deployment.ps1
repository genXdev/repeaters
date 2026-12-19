# CustomPowerShellPlugin: 8_Deployment hook (in-process).
# Deploys the built site with the selected deployment profile transport.
param($State, $PluginConfiguration)

$ErrorActionPreference = 'Stop'

$solutionRoot = [string]$State.ProjectConfiguration.SolutionRootFolder
$projectRoot = [string]$State.ProjectConfiguration.ProjectRootFolder
$optimized = [bool]$State.ProjectConfiguration.Optimize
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

$repeatersSection = $null
if ($profileData -is [System.Collections.IDictionary] -and $profileData.Contains('Repeaters')) {
    $repeatersSection = $profileData['Repeaters']
}
$deploySettings = $null
if ($repeatersSection -is [System.Collections.IDictionary] -and $repeatersSection.Contains('Deploy')) {
    $deploySettings = $repeatersSection['Deploy']
}

if ($null -eq $deploySettings) {
    throw ("Deployment profile '{0}' has no Repeaters.Deploy section." -f $profileName)
}

$transport = [string]$deploySettings['Transport']
if ([string]::IsNullOrWhiteSpace($transport) -or $transport -ieq 'None') {
    Write-Information ("Deployment profile '{0}': transport None; deployment skipped." -f $profileName)
    Write-DeploymentVerbose ("repeaters: profile '{0}', transport None (skipped)" -f $profileName)
    return
}

$relativeProjectDir = [IO.Path]::GetRelativePath($solutionRoot, $projectRoot)
$outDir = [IO.Path]::GetFullPath([IO.Path]::Combine(
        $projectRoot,
        [string]$State.ProjectConfiguration.ProjectRelativeOutputPath,
        $relativeProjectDir
    ))

Assert-RepeatersDeploymentValid -RegistryPath (Join-Path $projectRoot 'repeaters.json') -ProfileName $profileName

Invoke-DeploymentTransport `
    -DeploySettings $deploySettings `
    -SourcePath $outDir `
    -ProjectName 'repeaters' `
    -ProfileName $profileName `
    -Optimized:$optimized `
    -NonInteractive:$nonInteractive `
    -DefaultMirror $true
