param($State, $PluginConfiguration, $Deployment)

$projectRoot = $State.ProjectConfiguration.ProjectRootFolder
Write-Verbose ("API proxy server project ready for packaging: " + $projectRoot)
