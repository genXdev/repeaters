param($State, $PluginConfiguration, $Deployment)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'RepeaterDeploymentSettings.ps1')
Invoke-RepeatersDeploymentSettings -State $State -Deployment $Deployment
