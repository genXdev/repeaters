#requires -Version 7.0
<#
.SYNOPSIS
    Migrates ignored workspace files from the previous project folder.
.DESCRIPTION
    Moves project-local deployment profiles, drafts, DPAPI secrets, the local
    config/config.php, and VS Code deployment settings to the apiproxyserver
    project without overwriting newer destination files. Legacy project path
    references in migrated profile/settings files are updated to
    apiproxyserver. Conflicting files are preserved in an ignored backup folder
    under projects/apiproxyserver/.private. When the old workspace .private
    folder is detected, outdated repeaters deployment profiles/drafts are
    archived once under projects/repeaters/.private/deployment while DPAPI
    secrets are kept. Removes the old project folder when it contains no
    remaining files.
#>
param (
    [Parameter(Mandatory = $true)]
    [string]$SolutionRoot
)

$ErrorActionPreference = 'Stop'

$solutionRootPath = [System.IO.Path]::GetFullPath($SolutionRoot)
$oldProjectRoot = Join-Path $solutionRootPath 'projects/aprsserver'
$newProjectRoot = Join-Path $solutionRootPath 'projects/apiproxyserver'
$newProjectConfig = Join-Path $newProjectRoot '.PWA-configuration.json'

if (-not [System.IO.File]::Exists($newProjectConfig)) {
    Write-Host '[build.ps1] Skipping previous project workspace migration: projects/apiproxyserver is not present in this checkout.'
    exit 0
}

$hadOldWorkspacePrivate = [System.IO.Directory]::Exists((Join-Path $oldProjectRoot '.private'))
$legacyPathPattern = '(?i)(?<=[\\/])aprsserver(?=[\\/"'']|$)'
$backupRoot = Join-Path $newProjectRoot '.private/aprs-legacy-migration-backup'
$copiedCount = 0
$identicalCount = 0
$conflictCount = 0
$updatedPathCount = 0

function Get-MigrationFileHash {
    param([Parameter(Mandatory = $true)][string]$Path)

    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Write-MigrationFileContent {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][string]$Content
    )

    $directory = [System.IO.Path]::GetDirectoryName($Path)
    if (-not [System.IO.Directory]::Exists($directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }
    $temporaryPath = $Path + '.migrating-' + [guid]::NewGuid().ToString('N')
    try {
        [System.IO.File]::WriteAllText($temporaryPath, $Content, [System.Text.UTF8Encoding]::new($false))
        [System.IO.File]::Move($temporaryPath, $Path, $true)
    }
    finally {
        if ([System.IO.File]::Exists($temporaryPath)) {
            [System.IO.File]::Delete($temporaryPath)
        }
    }
}

function Copy-MigrationFile {
    param(
        [Parameter(Mandatory = $true)][string]$SourcePath,
        [Parameter(Mandatory = $true)][string]$DestinationPath
    )

    $directory = [System.IO.Path]::GetDirectoryName($DestinationPath)
    if (-not [System.IO.Directory]::Exists($directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }
    $temporaryPath = $DestinationPath + '.migrating-' + [guid]::NewGuid().ToString('N')
    try {
        [System.IO.File]::Copy($SourcePath, $temporaryPath, $false)
        [System.IO.File]::Move($temporaryPath, $DestinationPath)
    }
    finally {
        if ([System.IO.File]::Exists($temporaryPath)) {
            [System.IO.File]::Delete($temporaryPath)
        }
    }
}

function Test-OutdatedRepeatersDeploymentProfile {
    param([Parameter(Mandatory = $true)][string]$Path)

    try {
        $profileData = Import-PowerShellDataFile -LiteralPath $Path -ErrorAction Stop
    }
    catch {
        return $true
    }
    if ($profileData -isnot [System.Collections.IDictionary]) { return $true }

    $settingsKey = @($profileData.Keys | Where-Object { [string]$_ -ieq 'Settings' } | Select-Object -First 1)
    if ($settingsKey.Count -eq 0) { return $true }
    $settings = $profileData[$settingsKey[0]]
    if ($settings -isnot [System.Collections.IDictionary]) { return $true }

    $repeatersKey = @($settings.Keys | Where-Object { [string]$_ -ieq 'Repeaters' } | Select-Object -First 1)
    if ($repeatersKey.Count -eq 0) { return $true }
    $repeaters = $settings[$repeatersKey[0]]
    if ($repeaters -isnot [System.Collections.IDictionary]) { return $true }

    $flowKey = @($repeaters.Keys | Where-Object { [string]$_ -ieq 'UseCloudflareWorker' } | Select-Object -First 1)
    return ($flowKey.Count -eq 0)
}

function Archive-LegacyRepeatersDeploymentProfiles {
    $repeatersDeploymentRoot = Join-Path $solutionRootPath 'projects/repeaters/.private/deployment'
    if (-not [System.IO.Directory]::Exists($repeatersDeploymentRoot)) { return }

    $timestamp = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')
    $backupRoot = Join-Path $repeatersDeploymentRoot ('legacy-profile-backup-' + $timestamp)
    $counter = 1
    while ([System.IO.Directory]::Exists($backupRoot)) {
        $backupRoot = Join-Path $repeatersDeploymentRoot ('legacy-profile-backup-{0}-{1}' -f $timestamp, $counter)
        $counter++
    }

    $archivedCount = 0
    foreach ($folderName in @('profiles', 'drafts')) {
        $sourceFolder = Join-Path $repeatersDeploymentRoot $folderName
        if (-not [System.IO.Directory]::Exists($sourceFolder)) { continue }
        foreach ($file in ([System.IO.Directory]::EnumerateFiles($sourceFolder, '*.psd1') | Sort-Object)) {
            if (-not (Test-OutdatedRepeatersDeploymentProfile -Path $file)) { continue }

            $relativePath = [System.IO.Path]::GetRelativePath($repeatersDeploymentRoot, $file)
            $destinationPath = Join-Path $backupRoot $relativePath
            $destinationDirectory = [System.IO.Path]::GetDirectoryName($destinationPath)
            if (-not [System.IO.Directory]::Exists($destinationDirectory)) {
                [void][System.IO.Directory]::CreateDirectory($destinationDirectory)
            }
            [System.IO.File]::Move($file, $destinationPath, $true)
            $archivedCount++
        }
    }

    if ($archivedCount -gt 0) {
        Write-Host ("[build.ps1] Archived {0} outdated repeaters deployment profile/draft file(s) to '{1}'. Stored DPAPI secrets were kept. Run 'build -Project repeaters -ChangeDeployProfile' to create profiles with the new questionnaire." -f $archivedCount, $backupRoot)
    }
}

function Update-LegacyProjectPaths {
    param([Parameter(Mandatory = $true)][string]$Path)

    if (-not [System.IO.File]::Exists($Path)) { return $false }
    $text = [System.IO.File]::ReadAllText($Path)
    $updated = [regex]::Replace($text, $legacyPathPattern, 'apiproxyserver')
    if ($updated -ceq $text) { return $false }
    Write-MigrationFileContent -Path $Path -Content $updated
    return $true
}

function Get-MigrationBackupPath {
    param([Parameter(Mandatory = $true)][string]$RelativePath)

    $candidate = Join-Path $backupRoot $RelativePath
    if (-not [System.IO.File]::Exists($candidate)) { return $candidate }

    $counter = 1
    while ($true) {
        $suffixed = $candidate + '.old' + $(if ($counter -gt 1) { [string]$counter } else { '' })
        if (-not [System.IO.File]::Exists($suffixed)) { return $suffixed }
        $counter++
    }
}

function Migrate-MigrationFile {
    param(
        [Parameter(Mandatory = $true)][string]$SourcePath,
        [Parameter(Mandatory = $true)][string]$DestinationPath,
        [Parameter(Mandatory = $true)][string]$RelativeLabel,
        [bool]$RewriteProjectPaths = $false
    )

    if (-not [System.IO.File]::Exists($SourcePath)) { return }

    if (-not [System.IO.File]::Exists($DestinationPath)) {
        Copy-MigrationFile -SourcePath $SourcePath -DestinationPath $DestinationPath
        if ($RewriteProjectPaths -and (Update-LegacyProjectPaths -Path $DestinationPath)) {
            $script:updatedPathCount++
        }
        $script:copiedCount++
    }
    elseif ((Get-MigrationFileHash -Path $SourcePath) -eq (Get-MigrationFileHash -Path $DestinationPath)) {
        if ($RewriteProjectPaths -and (Update-LegacyProjectPaths -Path $DestinationPath)) {
            $script:updatedPathCount++
        }
        $script:identicalCount++
    }
    else {
        $backupPath = Get-MigrationBackupPath -RelativePath ($RelativeLabel -replace '/', '\')
        Copy-MigrationFile -SourcePath $SourcePath -DestinationPath $backupPath
        Write-Warning "Legacy workspace file '$RelativeLabel' conflicts with an existing apiproxyserver file; kept the existing file and backed up the old copy to '$backupPath'."
        $script:conflictCount++
    }

    [System.IO.File]::Delete($SourcePath)
}

function Migrate-MigrationDirectory {
    param(
        [Parameter(Mandatory = $true)][string]$SourceDirectory,
        [Parameter(Mandatory = $true)][string]$DestinationDirectory,
        [Parameter(Mandatory = $true)][string]$RelativePrefix,
        [bool]$RewriteProjectPaths = $false
    )

    if (-not [System.IO.Directory]::Exists($SourceDirectory)) { return }

    foreach ($file in ([System.IO.Directory]::EnumerateFiles($SourceDirectory, '*', [System.IO.SearchOption]::AllDirectories) | Sort-Object)) {
        $relativePath = [System.IO.Path]::GetRelativePath($SourceDirectory, $file)
        $destinationPath = Join-Path $DestinationDirectory $relativePath
        $label = ($RelativePrefix.TrimEnd('/') + '/' + ($relativePath -replace '\\', '/'))
        $fileNeedsPathRewrite = $RewriteProjectPaths -and ($relativePath -imatch '\.psd1$')
        Migrate-MigrationFile `
            -SourcePath $file `
            -DestinationPath $destinationPath `
            -RelativeLabel $label `
            -RewriteProjectPaths $fileNeedsPathRewrite
    }
}

function Remove-EmptyDirectoryTree {
    param([Parameter(Mandatory = $true)][string]$Path)

    if (-not [System.IO.Directory]::Exists($Path)) { return $true }
    foreach ($child in ([System.IO.Directory]::GetDirectories($Path) | Sort-Object)) {
        [void](Remove-EmptyDirectoryTree -Path $child)
    }
    if (@([System.IO.Directory]::GetFileSystemEntries($Path)).Count -eq 0) {
        [System.IO.Directory]::Delete($Path)
        return $true
    }
    return $false
}

if ([System.IO.Directory]::Exists($oldProjectRoot)) {
    Migrate-MigrationDirectory `
        -SourceDirectory (Join-Path $oldProjectRoot '.private') `
        -DestinationDirectory (Join-Path $newProjectRoot '.private') `
        -RelativePrefix '.private' `
        -RewriteProjectPaths $true

    Migrate-MigrationDirectory `
        -SourceDirectory (Join-Path $oldProjectRoot '.powershell/local') `
        -DestinationDirectory (Join-Path $newProjectRoot '.powershell/local') `
        -RelativePrefix '.powershell/local' `
        -RewriteProjectPaths $false

    Migrate-MigrationFile `
        -SourcePath (Join-Path $oldProjectRoot '.powershell/deploy.settings.psd1') `
        -DestinationPath (Join-Path $newProjectRoot '.powershell/deploy.settings.psd1') `
        -RelativeLabel '.powershell/deploy.settings.psd1' `
        -RewriteProjectPaths $true

    Migrate-MigrationFile `
        -SourcePath (Join-Path $oldProjectRoot 'config/config.php') `
        -DestinationPath (Join-Path $newProjectRoot 'config/config.php') `
        -RelativeLabel 'config/config.php'

    if (-not (Remove-EmptyDirectoryTree -Path $oldProjectRoot)) {
        Write-Warning "Legacy workspace folder '$oldProjectRoot' still contains unrelated files and was left in place."
    }
}

$newLocalConfig = Join-Path $newProjectRoot 'config/config.php'
if ([System.IO.File]::Exists($newLocalConfig)) {
    try {
        $configText = [System.IO.File]::ReadAllText($newLocalConfig)
        if ($configText -match "'allowedOrigins'\s*=>\s*\[\s*'\*'\s*\]") {
            Write-Warning "Local apiproxyserver config/config.php still allows every CORS origin ('*'). Review allowedOrigins and add allowedReferers (official defaults are documented in docs/feature-apiproxyserver.md)."
        }
    }
    catch {
        Write-Warning "Could not inspect migrated config/config.php for legacy CORS settings: $($_.Exception.Message)"
    }
}

$newSettingsFiles = [System.Collections.Generic.List[string]]::new()
$newDeploymentRoot = Join-Path $newProjectRoot '.private/deployment'
foreach ($folderName in @('profiles', 'drafts')) {
    $folder = Join-Path $newDeploymentRoot $folderName
    if (-not [System.IO.Directory]::Exists($folder)) { continue }
    foreach ($file in ([System.IO.Directory]::EnumerateFiles($folder, '*.psd1') | Sort-Object)) {
        $newSettingsFiles.Add($file)
    }
}
$newDeploymentSettings = Join-Path $newDeploymentRoot 'deploy.settings.psd1'
if ([System.IO.File]::Exists($newDeploymentSettings)) { $newSettingsFiles.Add($newDeploymentSettings) }
$newVsDeploymentSettings = Join-Path $newProjectRoot '.powershell/deploy.settings.psd1'
if ([System.IO.File]::Exists($newVsDeploymentSettings)) { $newSettingsFiles.Add($newVsDeploymentSettings) }
foreach ($file in $newSettingsFiles) {
    if (Update-LegacyProjectPaths -Path $file) {
        $script:updatedPathCount++
    }
}

if ($hadOldWorkspacePrivate) {
    Archive-LegacyRepeatersDeploymentProfiles
}

Write-Host ("[build.ps1] Migrated previous project workspace data to apiproxyserver: {0} file(s) copied, {1} already present, {2} conflict(s) backed up, {3} file(s) with legacy project paths updated." -f $copiedCount, $identicalCount, $conflictCount, $updatedPathCount)
