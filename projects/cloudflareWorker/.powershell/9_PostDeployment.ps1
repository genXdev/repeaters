param($State, $PluginConfiguration, $Deployment)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'Publish-CloudflareWorker.ps1')

if ($null -eq $Deployment -or -not ($Deployment -is [System.Collections.IDictionary])) {
    return
}

$settings = $Deployment['Settings']
$profileName = [string]$Deployment['ProfileName']
$projectConfiguration = $State.ProjectConfiguration
$solutionRoot = [IO.Path]::GetFullPath([string]$projectConfiguration.SolutionRootFolder)
$projectRoot = [IO.Path]::GetFullPath([string]$projectConfiguration.ProjectRootFolder)
$relativeProjectDirectory = [IO.Path]::GetRelativePath($solutionRoot, $projectRoot)
$sourcePath = [IO.Path]::GetFullPath([IO.Path]::Combine(
        $projectRoot,
        [string]$projectConfiguration.ProjectRelativeOutputPath,
        $relativeProjectDirectory
    ))

Publish-CloudflareWorker -Settings $settings -SourcePath $sourcePath -ProfileName $profileName
