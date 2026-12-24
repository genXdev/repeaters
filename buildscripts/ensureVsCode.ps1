#requires -Version 7.7
<#
.SYNOPSIS
    Ensures Visual Studio Code is available and opens the solution.
#>
& "$PSScriptRoot\ensuretoolchain.ps1"

function Test-AnyVSCodeInstalled {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code Insiders\Code - Insiders.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft VS Code Insiders\Code - Insiders.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft VS Code\Code.exe')
    )

    foreach ($candidate in $candidates) {
        if ([System.IO.File]::Exists($candidate)) { return $true }
    }

    foreach ($commandName in @('code-insiders', 'code')) {
        if (Get-Command -Name $commandName -ErrorAction SilentlyContinue) { return $true }
    }

    return $false
}

function Get-VSCodeCliPath {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code Insiders\bin\code-insiders.cmd'),
        (Join-Path $env:ProgramFiles 'Microsoft VS Code Insiders\bin\code-insiders.cmd'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin\code.cmd'),
        (Join-Path $env:ProgramFiles 'Microsoft VS Code\bin\code.cmd')
    )

    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
    }

    foreach ($commandName in @('code-insiders', 'code')) {
        $command = Get-Command -Name $commandName -ErrorAction SilentlyContinue
        if ($command) { return $command.Source }
    }

    return $null
}

function Install-RecommendedVSCodeExtensions {
    param(
        [Parameter(Mandatory = $true)][string] $SolutionRoot,
        [Parameter(Mandatory = $true)][string] $VSCodeCli
    )

    $extensionsFile = Join-Path $SolutionRoot '.vscode\extensions.json'
    if (-not (Test-Path -LiteralPath $extensionsFile -PathType Leaf)) { return }

    try {
        $configuration = Get-Content -LiteralPath $extensionsFile -Raw | ConvertFrom-Json
        $recommendations = @($configuration.recommendations |
            Where-Object { $_ -is [string] -and -not [string]::IsNullOrWhiteSpace($_) } |
            ForEach-Object { $_.Trim() } |
            Select-Object -Unique)
    }
    catch {
        Write-Warning "Could not read recommended extensions from '$extensionsFile': $($_.Exception.Message)"
        return
    }

    if ($recommendations.Count -eq 0) { return }

    $installed = @(& $VSCodeCli --list-extensions 2>$null)
    if ($LASTEXITCODE -ne 0) {
        Write-Warning 'Could not list installed Visual Studio Code extensions.'
        return
    }

    foreach ($extensionId in $recommendations) {
        if ($installed -contains $extensionId) { continue }

        Write-Host "Installing recommended Visual Studio Code extension: $extensionId"
        & $VSCodeCli --install-extension $extensionId --force
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Failed to install Visual Studio Code extension '$extensionId'."
        }
    }
}

$solutionRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$hadVSCodeBefore = Test-AnyVSCodeInstalled

GenXdev\EnsureVSCode -SkipPSModuleDev -AutoConsent -AutoConsentAllPackages

if (-not $hadVSCodeBefore) {
    $vscodeCli = Get-VSCodeCliPath
    if ($null -ne $vscodeCli) {
        Install-RecommendedVSCodeExtensions -SolutionRoot $solutionRoot -VSCodeCli $vscodeCli
    }
    else {
        Write-Warning 'Visual Studio Code was not found after installation; skipping recommended extension setup.'
    }
}

Set-Location -LiteralPath $solutionRoot

GenXdev\VSCode . -SkipPSModuleDev -AutoConsent -AutoConsentAllPackages
