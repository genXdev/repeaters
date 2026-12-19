# CustomPowerShellPlugin: 4_CopyToOutput hook (auto-scaffolded).
# Runs out-of-process via 'pwsh -NoProfile'. Directory locations come
# from the project configuration; load the full configuration yourself
# from the project root if you need it.
param(
    [string]$SolutionRootFolder,
    [string]$ProjectRootFolder,
    [string]$ProjectRelativeOutputPath,
    [string]$SourceFolderName,
    [string]$AssetsFolderName,
    [string]$ImageAssetsFolderName,
    [string]$StyleAssetsFolderName,
    [string]$AudioAssetsFolderName,
    [string]$DataAssetsFolderName,
    [string]$ScriptAssetsFolderName,
    [string]$ScriptBundleAssetsFolderName,
    [string]$ProjectName,
    [bool]$Optimize,
    [bool]$Obfuscate
)

$relativeProjectDir = [IO.Path]::GetRelativePath($SolutionRootFolder, $ProjectRootFolder);

$outDir = [IO.Path]::GetFullPath([IO.Path]::Combine(
        $ProjectRootFolder,
        $ProjectRelativeOutputPath,
        $relativeProjectDir
    ));

$robocopyCommonArgs = @("/COPY:DAT", "/R:3", "/W:5", "/NFL", "/NDL", "/NJH", "/NJS", "/nc", "/ns", "/np")

foreach ($directoryName in @("src", "bin", "public", "apache", "systemd", "config")) {
    $sourceDirectory = Join-Path $ProjectRootFolder $directoryName;
    if (-not (Test-Path -LiteralPath $sourceDirectory -PathType Container)) {
        continue;
    }

    $destinationDirectory = Join-Path $outDir $directoryName;
    $robocopyResult = & robocopy $sourceDirectory $destinationDirectory /E /XF "config.php" "*.log" @robocopyCommonArgs 2>&1;
    if ($LASTEXITCODE -ge 8) {
        throw ("robocopy failed with exit code {0} for {1}: {2}" -f $LASTEXITCODE, $directoryName, ($robocopyResult -join ' '));
    }
}

$rootFiles = @(@("README.md", "install-apache-php.sh") |
    Where-Object { Test-Path -LiteralPath (Join-Path $ProjectRootFolder $_) -PathType Leaf });

if ($rootFiles) {
    $robocopyResult = & robocopy $ProjectRootFolder $outDir @rootFiles @robocopyCommonArgs 2>&1;
    if ($LASTEXITCODE -ge 8) {
        throw ("robocopy failed with exit code {0} for root files: {1}" -f $LASTEXITCODE, ($robocopyResult -join ' '));
    }
}
