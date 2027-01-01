param($State, $PluginConfiguration, $Deployment)

$projectRoot = $State.ProjectConfiguration.ProjectRootFolder
Write-Verbose ("Cloudflare Worker project ready for packaging: " + $projectRoot)
