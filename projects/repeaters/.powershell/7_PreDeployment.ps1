param($State, $PluginConfiguration, $Deployment)

$solutionRoot = $State.ProjectConfiguration.SolutionRootFolder
$projectRoot = $State.ProjectConfiguration.ProjectRootFolder
$relativeProjectPath = [System.IO.Path]::GetRelativePath($solutionRoot, $projectRoot)
$outDir = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine(
    $projectRoot,
    $State.ProjectConfiguration.ProjectRelativeOutputPath,
    $relativeProjectPath))

$manifest = @{
    generatedAt = [DateTime]::UtcNow.ToString("o")
    stations = @{}
    coveragemaps = @{}
    images = @{}
}

$relocations = @{}
foreach ($entry in $State.FileRelocations.GetEnumerator()) {
    $relocations[$entry.Key.Replace("/", "\").ToLowerInvariant()] = $entry.Value.Replace("\", "/")
}

$imagesRoot = [System.IO.Path]::Combine($outDir, "assets", "images")
if (Test-Path -LiteralPath $imagesRoot) {
    foreach ($file in [System.IO.Directory]::EnumerateFiles(
        $imagesRoot, "*", [System.IO.SearchOption]::AllDirectories)) {

        $relativePath = [System.IO.Path]::GetRelativePath($outDir, $file).Replace("\", "/")
        if ($relativePath -eq "assets/images/image-manifest.json") { continue }
        $segments = $relativePath.Split("/")
        if ($segments.Length -lt 3 -or $segments[0] -ne "assets" -or $segments[1] -ne "images") { continue }

        $originalRelativePath = $relativePath
        foreach ($oldKey in $relocations.Keys) {
            if ($relocations[$oldKey] -eq $relativePath) {
                $originalRelativePath = $oldKey.Replace("\", "/")
                break
            }
        }

        $fileName = [System.IO.Path]::GetFileName($originalRelativePath)
        if ($segments.Length -eq 4 -and $segments[2] -eq "stations") {
            $manifest.stations[$fileName] = $relativePath
        }
        elseif ($segments.Length -eq 4 -and $segments[2] -eq "coveragemaps") {
            $manifest.coveragemaps[$fileName] = $relativePath
        }
        elseif ($segments.Length -eq 3) {
            $manifest.images[$fileName] = $relativePath
        }
    }
}

$manifestPath = [System.IO.Path]::Combine($imagesRoot, "image-manifest.json")
if (-not (Test-Path -LiteralPath $imagesRoot)) {
    [System.IO.Directory]::CreateDirectory($imagesRoot) | Out-Null
}

$json = $manifest | ConvertTo-Json -Depth 5 -Compress
[System.IO.File]::WriteAllText($manifestPath, $json, [System.Text.UTF8Encoding]::new($false))
Write-Verbose ("Generated image manifest: " + $manifestPath)
