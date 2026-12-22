param($State, $PluginConfiguration, $Deployment)

$projectRoot = $State.ProjectConfiguration.ProjectRootFolder
Write-Verbose ("APRS server project ready for packaging: " + $projectRoot)
