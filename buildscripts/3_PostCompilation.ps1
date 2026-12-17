# CustomPowerShellPlugin: 3_PostCompilation hook (auto-scaffolded).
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

