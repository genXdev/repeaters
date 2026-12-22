#requires -Version 7.7
<#
.SYNOPSIS
    Unattended bootstrap for the Repeaters build.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.43.0 available, and imports it.
#>
param (
)

begin {
    $AutoConsentAllPackages = $true
    $AutoConsent = $true

    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'

    $MinimumPSVersion = [version]'7.7.0'
    $RequiredModuleName = 'GenXdev.PWA'
    $RequiredModuleVersion = [version]'3.43.0'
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

    function Test-LegacyDeploymentMigrationNeeded {
        param([Parameter(Mandatory = $true)][string]$LegacyRoot)

        if (-not [System.IO.Directory]::Exists($LegacyRoot)) { return $false }
        if ([System.IO.File]::Exists((Join-Path $LegacyRoot 'deploy.settings.psd1'))) { return $true }
        foreach ($folderName in @('profiles', 'secrets', 'drafts')) {
            $folder = Join-Path $LegacyRoot $folderName
            if (-not [System.IO.Directory]::Exists($folder)) { continue }
            foreach ($file in [System.IO.Directory]::EnumerateFiles($folder, '*', [System.IO.SearchOption]::AllDirectories)) {
                return $true
            }
        }
        return $false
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

    Set-BuildExecutionPolicy

    $solutionRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
    $legacyDeploymentRoot = Join-Path $solutionRoot '.private/deployment'
    if (Test-LegacyDeploymentMigrationNeeded -LegacyRoot $legacyDeploymentRoot) {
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
}
