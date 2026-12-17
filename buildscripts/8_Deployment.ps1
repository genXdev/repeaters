# CustomPowerShellPlugin: EnsureToolChain hook (auto-scaffolded).
# Runs in-process during the build. $State is the typed PWABuildState;
# $PluginConfiguration is the typed CustomPowerShellPluginConfiguration.
param($State, $PluginConfiguration)

$projectRoot = $State.ProjectConfiguration.ProjectRootFolder;
$solutionRoot = $State.ProjectConfiguration.SolutionRootFolder;
$relativeProjectDir = [IO.Path]::GetRelativePath($solutionRoot, $projectRoot);

$outDir = [IO.Path]::GetFullPath([IO.Path]::Combine(
        $projectRoot,
        $State.ProjectConfiguration.ProjectRelativeOutputPath,
        $relativeProjectDir
    ));

$siteHostName = @($State.ProjectConfiguration.Plugins |
        Where-Object { $_.PluginName -eq 'PWAMetaPlugin' } | ForEach-Object {

            $appSiteUrl = if ($State.ProjectConfiguration.Optimize) {
                [string]$_.PluginConfiguration.AppMetaData.SiteUrlOptimized
            }
            else {
                [string]$_.PluginConfiguration.AppMetaData.SiteUrlUnoptimized
            }

            [Uri]::new([string]$appSiteUrl).Host
        } | Select-Object -first 1)[0];

