#requires -Version 7.7
<#
.SYNOPSIS
    Unattended bootstrap for the Repeaters build.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.42.0+ available, and imports it.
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
    $RequiredModuleVersion = [version]'3.42.0'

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
            Where-Object { $_.Version -ge $RequiredModuleVersion } |
            Sort-Object -Property Version -Descending |
            Select-Object -First 1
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

        Get-Content "$([IO.Path]::GetDirectoryName((Get-Module GenXdev).Path))\cmdlets-meta.json" | ConvertFrom-Json | ForEach-Object { @{ CmdletName = "GenXdev\$($_.CmdletName)"; Synopsis = "$($_.Synopsis)"; Description = "$($_.Description)" } } | ConvertTo-Json | Out-File "$PSScriptRoot\..\docs\reference-genXdev.cmdlets.json"
    }

    Set-BuildExecutionPolicy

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
    Import-Module -Name $RequiredModuleName -MinimumVersion $RequiredModuleVersion -Force -Global

    # Match the npm global prefix expected by the Ensure* functions.
    $env:npm_config_prefix = Join-Path $env:APPDATA 'npm'

    GenXdev.PWA\EnsureNodeJs -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsurePrettier -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsureTypeScript -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsureRollup -AutoConsent -AutoConsentAllPackages
    GenXdev.PWA\EnsureEsbuild -AutoConsent -AutoConsentAllPackages
}
