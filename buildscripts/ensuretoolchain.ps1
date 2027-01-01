#requires -Version 7.7
<#
.SYNOPSIS
    Unattended bootstrap for the Repeaters build.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.48.0 available, and imports it.
#>
param (
)

begin {
    function Clear-BuildConsole {
        if (-not [string]::IsNullOrWhiteSpace($env:CI) -or
            [Console]::IsOutputRedirected -or
            [Console]::IsInputRedirected) {
            return
        }

        try {
            Clear-Host -ErrorAction Stop
        }
        catch {
        }
    }

    Clear-BuildConsole

    $AutoConsentAllPackages = $true
    $AutoConsent = $true

    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'

    $MinimumPSVersion = [version]'7.7.0'
    $RequiredModuleName = 'GenXdev.PWA'
    $RequiredModuleVersion = [version]'3.48.0'
    $referencePath = Join-Path $PSScriptRoot '..\docs\reference-genXdev.cmdlets.json'

    if ($PSVersionTable.PSVersion -lt $MinimumPSVersion) {
        throw "PowerShell $MinimumPSVersion or newer is required. Current version: $($PSVersionTable.PSVersion)."
    }

    # 2a) Ensure execution policy is RemoteSigned.
    function Set-BuildExecutionPolicy {
        foreach ($scope in @('LocalMachine', 'CurrentUser', 'Process')) {
            try {
                Set-ExecutionPolicy -Scope $scope -ExecutionPolicy RemoteSigned -Force -ErrorAction Stop
                return
            }
            catch {
                if ($scope -eq 'Process') { throw }
            }
        }
    }

    function Get-BuildModule {
        Get-Module -ListAvailable -Name $RequiredModuleName |
            Where-Object { $_.Version -eq $RequiredModuleVersion } |
            Select-Object -First 1
    }

    function Set-PowerShellHomeModulePathFirst {
        $psHomeModules = Join-Path $PSHOME 'Modules'
        $normalized = $psHomeModules.TrimEnd('\')
        $parts = @($env:PSModulePath -split ';' |
            Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        $remaining = @($parts |
            Where-Object { $_.TrimEnd('\') -ine $normalized })
        $reordered = (@($normalized) + $remaining) -join ';'
        if ($reordered -cne $env:PSModulePath) {
            $env:PSModulePath = $reordered
        }
    }

    function Add-PowerShellToUserPath {
        if ($env:REPEATERS_PWSH_FALLBACK -eq '1') { return }

        $pwshDirectory = Split-Path -Parent ([Environment]::ProcessPath)
        if ([string]::IsNullOrWhiteSpace($pwshDirectory)) { return }

        $normalized = $pwshDirectory.TrimEnd('\')
        $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
        $parts = @($userPath -split ';' |
            Where-Object {
                -not [string]::IsNullOrWhiteSpace($_) -and
                $_.TrimEnd('\') -ine $normalized
            })

        $updated = (@($normalized) + $parts) -join ';'
        if ($updated -cne $userPath) {
            [Environment]::SetEnvironmentVariable('Path', $updated, 'User')
        }

        $processPath = [Environment]::GetEnvironmentVariable('Path', 'Process')
        $processParts = @($processPath -split ';' |
            Where-Object {
                -not [string]::IsNullOrWhiteSpace($_) -and
                $_.TrimEnd('\') -ine $normalized
            })
        $updatedProcessPath = (@($normalized) + $processParts) -join ';'
        if ($updatedProcessPath -cne $processPath) {
            $env:Path = $updatedProcessPath
        }
    }

    function Test-ProjectDeploymentMigrationNeeded {
        param([Parameter(Mandatory = $true)][string]$SolutionRoot)

        foreach ($projectName in @('repeaters', 'apiproxyserver')) {
            $deploymentRoot = Join-Path $SolutionRoot "projects/$projectName/.private/deployment"
            if (-not [System.IO.Directory]::Exists($deploymentRoot)) { continue }

            $settingsPath = Join-Path $deploymentRoot 'deploy.settings.psd1'
            if ([System.IO.File]::Exists($settingsPath)) {
                try {
                    $settings = Import-PowerShellDataFile -LiteralPath $settingsPath -ErrorAction Stop
                    if ($settings -is [System.Collections.IDictionary]) {
                        $profilesKey = @($settings.Keys | Where-Object { [string]$_ -ieq 'Profiles' } | Select-Object -First 1)
                        if ($profilesKey.Count -gt 0 -and $settings[$profilesKey[0]] -is [System.Collections.IDictionary] -and $settings[$profilesKey[0]].Count -gt 0) {
                            return $true
                        }
                    }
                }
                catch {
                    # Let normal profile loading report unreadable project deployment settings.
                }
            }

            foreach ($folderName in @('profiles', 'drafts')) {
                $folder = Join-Path $deploymentRoot $folderName
                if (-not [System.IO.Directory]::Exists($folder)) { continue }
                foreach ($file in [System.IO.Directory]::EnumerateFiles($folder, '*.psd1')) {
                    try {
                        $profileData = Import-PowerShellDataFile -LiteralPath $file -ErrorAction Stop
                    }
                    catch {
                        continue
                    }
                    if ($profileData -isnot [System.Collections.IDictionary]) { continue }
                    $settingsKey = @($profileData.Keys | Where-Object { [string]$_ -ieq 'Settings' } | Select-Object -First 1)
                    if ($settingsKey.Count -eq 0) { return $true }
                    $profileSettings = $profileData[$settingsKey[0]]
                    if ($profileSettings -isnot [System.Collections.IDictionary]) { return $true }
                    if ($projectName -eq 'repeaters') {
                        $mapProviderKey = @($profileSettings.Keys | Where-Object { [string]$_ -ieq 'MapProvider' } | Select-Object -First 1)
                        if ($mapProviderKey.Count -eq 0) { return $true }
                        $raw = [System.IO.File]::ReadAllText($file)
                        if ($raw -imatch '(GoogleMapsApiKey|MapsApiKey)\s*=') { return $true }
                    }
                }
            }

            $secretsFolder = Join-Path $deploymentRoot 'secrets'
            if ([System.IO.Directory]::Exists($secretsFolder)) {
                foreach ($file in [System.IO.Directory]::EnumerateFiles($secretsFolder, '*.dpapi')) {
                    $secretName = [System.IO.Path]::GetFileNameWithoutExtension($file)
                    if ($secretName -imatch '^(maps|repeaters|aprs)-') { return $true }
                }
            }
        }
        return $false
    }

    function Test-ApiProxyServerWorkspaceMigrationNeeded {
        param([Parameter(Mandatory = $true)][string]$SolutionRoot)

        $newProjectConfig = Join-Path $SolutionRoot 'projects/apiproxyserver/.PWA-configuration.json'
        if (-not [System.IO.File]::Exists($newProjectConfig)) { return $false }

        $oldProjectRoot = Join-Path $SolutionRoot 'projects/aprsserver'
        if ([System.IO.Directory]::Exists((Join-Path $oldProjectRoot '.private'))) { return $true }
        if ([System.IO.File]::Exists((Join-Path $oldProjectRoot 'config/config.php'))) { return $true }
        if ([System.IO.File]::Exists((Join-Path $oldProjectRoot '.powershell/deploy.settings.psd1'))) { return $true }
        if ([System.IO.Directory]::Exists((Join-Path $oldProjectRoot '.powershell/local'))) { return $true }

        $legacyPathPattern = '(?i)(?<=[\\/])aprsserver(?=[\\/"'']|$)'
        $newProjectRoot = Join-Path $SolutionRoot 'projects/apiproxyserver'
        $newDeploymentRoot = Join-Path $newProjectRoot '.private/deployment'
        $candidates = [System.Collections.Generic.List[string]]::new()
        foreach ($folderName in @('profiles', 'drafts')) {
            $folder = Join-Path $newDeploymentRoot $folderName
            if (-not [System.IO.Directory]::Exists($folder)) { continue }
            foreach ($file in [System.IO.Directory]::EnumerateFiles($folder, '*.psd1')) {
                $candidates.Add($file)
            }
        }
        if ([System.IO.File]::Exists((Join-Path $newDeploymentRoot 'deploy.settings.psd1'))) {
            $candidates.Add((Join-Path $newDeploymentRoot 'deploy.settings.psd1'))
        }
        if ([System.IO.File]::Exists((Join-Path $newProjectRoot '.powershell/deploy.settings.psd1'))) {
            $candidates.Add((Join-Path $newProjectRoot '.powershell/deploy.settings.psd1'))
        }
        foreach ($file in $candidates) {
            try {
                if ([regex]::IsMatch([System.IO.File]::ReadAllText($file), $legacyPathPattern)) { return $true }
            }
            catch {
                continue
            }
        }
        return $false
    }

    function Test-LegacyDeploymentMigrationNeeded {
        param([Parameter(Mandatory = $true)][string]$SolutionRoot)

        $legacyRoot = Join-Path $SolutionRoot '.private/deployment'
        if ([System.IO.Directory]::Exists($legacyRoot)) {
            if ([System.IO.File]::Exists((Join-Path $legacyRoot 'deploy.settings.psd1'))) { return $true }
            foreach ($folderName in @('profiles', 'secrets', 'drafts')) {
                $folder = Join-Path $legacyRoot $folderName
                if (-not [System.IO.Directory]::Exists($folder)) { continue }
                foreach ($file in [System.IO.Directory]::EnumerateFiles($folder, '*', [System.IO.SearchOption]::AllDirectories)) {
                    return $true
                }
            }
        }

        return (Test-ProjectDeploymentMigrationNeeded -SolutionRoot $SolutionRoot)
    }

    function Install-BuildModule {
        if (-not (Get-PackageProvider -Name NuGet -ListAvailable -ErrorAction SilentlyContinue)) {
            Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Scope CurrentUser -Force | Out-Null
        }

        if (-not (Get-PSRepository -Name PSGallery -ErrorAction SilentlyContinue)) {
            Register-PSRepository -Default -ErrorAction Stop
        }

        Set-PSRepository -Name PSGallery -InstallationPolicy Trusted
        Install-Module -Name $RequiredModuleName -RequiredVersion $RequiredModuleVersion -Scope CurrentUser -Force -AcceptLicense -AllowClobber

        if (Test-Path -LiteralPath $referencePath -PathType Leaf) {
            Remove-Item -LiteralPath $referencePath -Force
        }
    }

    function Install-RepeatersPowerShellProfileHook {
        if (-not [string]::IsNullOrWhiteSpace($env:CI)) { return }

        $profilePath = [string]$Profile
        if ([string]::IsNullOrWhiteSpace($profilePath)) { return }

        $startMarker = '# >>> Repeaters toolchain bootstrap >>>'
        $endMarker = '# <<< Repeaters toolchain bootstrap <<<'

        $hookText = @'
# >>> Repeaters toolchain bootstrap >>>
# Managed by buildscripts/ensuretoolchain.ps1; keep this block when editing.
if ($env:TERM_PROGRAM -eq 'vscode' -or $env:VSCODE_PID -or $env:VSCODE_IPC_HOOK_CLI -or $env:VSCODE_INJECTION) {
    $repeatersRoot = $null
    $candidate = (Get-Location).Path
    while (-not [string]::IsNullOrWhiteSpace($candidate)) {
        if ((Test-Path -LiteralPath (Join-Path $candidate 'buildscripts\ensuretoolchain.ps1') -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $candidate 'docs\reference-genXdev.cmdlets.json') -PathType Leaf)) {
            $repeatersRoot = $candidate
            break
        }
        $parent = Split-Path -Parent $candidate
        if ([string]::IsNullOrWhiteSpace($parent) -or $parent -eq $candidate) { break }
        $candidate = $parent
    }
    if ($repeatersRoot) {
        try {
            Set-Location -LiteralPath $repeatersRoot
            & (Join-Path $repeatersRoot 'buildscripts\ensuretoolchain.ps1')
            Import-Module -Name (Join-Path $repeatersRoot 'buildscripts\build.psm1') -Force -DisableNameChecking -Global
            try { Clear-Host -ErrorAction Stop } catch { }
            build -?
        }
        catch {
            Write-Warning ('Repeaters toolchain bootstrap failed: ' + $_.Exception.Message)
        }
        return
    }
}
# <<< Repeaters toolchain bootstrap <<<
'@

        try {
            $directory = Split-Path -Parent $profilePath
            if (-not [string]::IsNullOrWhiteSpace($directory) -and
                -not (Test-Path -LiteralPath $directory -PathType Container)) {
                New-Item -ItemType Directory -Path $directory -Force | Out-Null
            }

            $hasBom = $false
            $existing = ''
            if (Test-Path -LiteralPath $profilePath -PathType Leaf) {
                $bytes = [System.IO.File]::ReadAllBytes($profilePath)
                $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and
                    $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
                $existing = [System.IO.File]::ReadAllText($profilePath)
            }

            $remaining = $existing
            if ($existing.Contains($startMarker)) {
                $remaining = [regex]::Replace(
                    $existing,
                    '(?s)' + [regex]::Escape($startMarker) + '.*?' +
                        [regex]::Escape($endMarker) + '\r?\n?',
                    '')
                $remaining = $remaining.TrimStart([char[]]"`r`n")
            }

            $newline = [Environment]::NewLine
            $hookBlock = $hookText.Replace("`r`n", "`n").Replace("`n", $newline)
            $updated = $hookBlock + $newline
            if ($remaining.Length -gt 0) {
                $updated += $remaining
            }

            if ($updated -ceq $existing) { return }

            [System.IO.File]::WriteAllText(
                $profilePath,
                $updated,
                [System.Text.UTF8Encoding]::new($hasBom))
        }
        catch {
            Write-Warning "Could not update PowerShell profile '$profilePath': $($_.Exception.Message)"
        }
    }

    Set-BuildExecutionPolicy
    Set-PowerShellHomeModulePathFirst
    Add-PowerShellToUserPath

    $solutionRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
    if (Test-ApiProxyServerWorkspaceMigrationNeeded -SolutionRoot $solutionRoot) {
        Write-Host '[build.ps1] Migrating previous project workspace files to the apiproxyserver project...'
        & (Join-Path $PSScriptRoot 'migrate-apiproxyserver-workspace.ps1') -SolutionRoot $solutionRoot
    }

    if (Test-LegacyDeploymentMigrationNeeded -SolutionRoot $solutionRoot) {
        Write-Host '[build.ps1] Migrating legacy deployment profiles to project-local stores...'
        & (Join-Path $PSScriptRoot 'migrate-legacy-deployment.ps1') -SolutionRoot $solutionRoot
    }

    $module = Get-BuildModule
    if (-not $module) {
        Write-Host "[build.ps1] Installing module $RequiredModuleName $RequiredModuleVersion..."
        Install-BuildModule
        $module = Get-BuildModule
        if (-not $module) {
            throw "Module $RequiredModuleName $RequiredModuleVersion could not be installed."
        }
    }

    Write-Host "[build.ps1] Loading module $RequiredModuleName $($module.Version)..."
    Import-Module -Name $RequiredModuleName -RequiredVersion $RequiredModuleVersion -Force -Global
    Clear-BuildConsole
    if (-not (Test-Path -LiteralPath $referencePath -PathType Leaf)) {
        $genXdevModule = Get-Module -Name 'GenXdev'
        $cmdletsMetaPath = Join-Path $genXdevModule.ModuleBase 'cmdlets-meta.json'
        Get-Content -LiteralPath $cmdletsMetaPath -Raw |
            ConvertFrom-Json |
            ForEach-Object { @{ CmdletName = "GenXdev\$($_.CmdletName)"; Synopsis = "$($_.Synopsis)"; Description = "$($_.Description)" } } |
            ConvertTo-Json |
            Set-Content -LiteralPath $referencePath -Encoding utf8
    }

    # Match the npm global prefix expected by the Ensure* functions.
    $env:npm_config_prefix = Join-Path $env:APPDATA 'npm'

    GenXdev.PWA\EnsureNodeJs -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsurePrettier -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsureTypeScript -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsureRollup -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsureEsbuild -AutoConsent -AutoConsentAllPackages

    $buildModulePath = Join-Path $PSScriptRoot 'build.psm1'
    if (Test-Path -LiteralPath $buildModulePath -PathType Leaf) {
        Import-Module -Name $buildModulePath -Force -DisableNameChecking -Global
    }

    Install-RepeatersPowerShellProfileHook
}
