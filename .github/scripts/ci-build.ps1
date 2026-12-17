#requires -Version 7.0
<#
.SYNOPSIS
    Runs make.cmd and reports compiler errors as GitHub Actions annotations.
#>

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$tempDir = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
$logPath = Join-Path $tempDir 'repeaters-build.log'

if (Test-Path -LiteralPath $logPath) {
    Remove-Item -LiteralPath $logPath -Force
}

Push-Location $repoRoot
try {
    & cmd.exe /d /c ".\make.cmd > `"$logPath`" 2>&1"
    $exitCode = $LASTEXITCODE
}
finally {
    Pop-Location
}

$logText = ''
if (Test-Path -LiteralPath $logPath) {
    $logText = Get-Content -LiteralPath $logPath -Raw
}

if ($logText) {
    Write-Output $logText.TrimEnd()
}
Write-Output "make.cmd exited with code $exitCode."

function ConvertTo-GitHubProperty {
    param([string]$Value)

    $Value = $Value.Replace('%', '%25')
    $Value = $Value.Replace("`r", '%0D').Replace("`n", '%0A')
    return $Value.Replace(':', '%3A').Replace(',', '%2C')
}

function ConvertTo-GitHubMessage {
    param([string]$Value)

    $Value = $Value.Replace('%', '%25')
    return $Value.Replace("`r", '%0D').Replace("`n", '%0A')
}

function Get-AnnotationPath {
    param([string]$Path)

    $relative = [IO.Path]::GetRelativePath($repoRoot, $Path)
    if ($relative.StartsWith('..')) {
        return $Path
    }
    return $relative.Replace('\', '/')
}

$errors = [System.Collections.Generic.List[object]]::new()
$seenErrors = [System.Collections.Generic.HashSet[string]]::new(
    [StringComparer]::OrdinalIgnoreCase)

foreach ($rawLine in ($logText -split "\r?\n")) {
    $line = $rawLine.TrimEnd()

    $match = [regex]::Match(
        $line,
        '\[(?<file>[A-Za-z]:\\[^()\r\n]+)\((?<line>\d+),(?<col>\d+)\):\s*(?<severity>error|warning)\s+(?<code>[A-Z]+\d+):\s*(?<message>.+?)\]\s*$')
    if (-not $match.Success) {
        $match = [regex]::Match(
            $line,
            '(?<file>[A-Za-z]:\\[^()\r\n]+)\((?<line>\d+),(?<col>\d+)\):\s*(?<severity>error|warning)\s+(?<code>[A-Z]+\d+):\s*(?<message>.+?)\s*$')
    }
    if (-not $match.Success) {
        $match = [regex]::Match(
            $line,
            '^(?<file>[A-Za-z]:\\[^:\r\n]+):(?<line>\d+):(?<col>\d+):\s*(?<severity>error|warning)?\s*(?<code>AS\d+)?:?\s*(?<message>.+)$')
    }
    if (-not $match.Success) {
        continue
    }

    $key = '{0}|{1}|{2}|{3}|{4}' -f $match.Groups['file'].Value,
        $match.Groups['line'].Value, $match.Groups['col'].Value,
        $match.Groups['code'].Value, $match.Groups['message'].Value
    if (-not $seenErrors.Add($key)) {
        continue
    }

    $severity = $match.Groups['severity'].Value
    if (-not $severity) {
        $severity = 'error'
    }

    $errors.Add([pscustomobject]@{
        File = $match.Groups['file'].Value
        Line = $match.Groups['line'].Value
        Column = $match.Groups['col'].Value
        Severity = $severity
        Code = $match.Groups['code'].Value
        Message = $match.Groups['message'].Value
    })
}

foreach ($errorItem in $errors) {
    $command = if ($errorItem.Severity -eq 'warning') { 'warning' } else { 'error' }
    $properties = @(
        "file=$(ConvertTo-GitHubProperty (Get-AnnotationPath $errorItem.File))"
        "line=$($errorItem.Line)"
        "col=$($errorItem.Column)"
    )
    if ($errorItem.Code) {
        $properties += "title=$(ConvertTo-GitHubProperty $errorItem.Code)"
    }

    Write-Output "::$command $($properties -join ',')::$(ConvertTo-GitHubMessage $errorItem.Message)"
}

$otherErrors = [System.Collections.Generic.List[string]]::new()
$seenOtherErrors = [System.Collections.Generic.HashSet[string]]::new(
    [StringComparer]::OrdinalIgnoreCase)
foreach ($rawLine in ($logText -split "\r?\n")) {
    $line = $rawLine.Trim()
    if (-not $line -or $line -match '^\s*at\s') {
        continue
    }
    if ($line -notmatch '(?i)\b(error|errors|failed|failure|exception)\b') {
        continue
    }
    if ($errors | Where-Object {
            $line.Contains($_.File) -and $line.Contains("($($_.Line),$($_.Column))")
        }) {
        continue
    }
    if ($seenOtherErrors.Add($line)) {
        $otherErrors.Add($line)
    }
}

if ($errors.Count -gt 0) {
    $failedItems = @($errors | Where-Object Severity -eq 'error')
    if ($failedItems.Count -gt 0 -and $exitCode -eq 0) {
        Write-Output '::error title=Build validation failed::Compiler errors were reported but make.cmd exited with code 0.'
        $exitCode = 1
    }
}

if ($env:GITHUB_STEP_SUMMARY) {
    $summary = [System.Collections.Generic.List[string]]::new()
    if ($exitCode -eq 0) {
        $summary.Add('## Repeaters build succeeded')
        $summary.Add('')
        $summary.Add('`make.cmd` completed without errors.')
    }
    else {
        $summary.Add('## Repeaters build failed')
        $summary.Add('')
        $summary.Add("`make.cmd` exited with code $exitCode.")
    }

    if ($errors.Count -gt 0) {
        $summary.Add('')
        $summary.Add('### Compiler diagnostics')
        $summary.Add('')
        foreach ($errorItem in $errors) {
            $relativePath = Get-AnnotationPath $errorItem.File
            $summary.Add("- **${relativePath}:$($errorItem.Line):$($errorItem.Column)** — " +
                "$($errorItem.Code): $($errorItem.Message)")
        }
    }

    if ($exitCode -ne 0 -and $otherErrors.Count -gt 0) {
        $summary.Add('')
        $summary.Add('### Other errors')
        $summary.Add('')
        $summary.Add('```text')
        foreach ($line in $otherErrors) {
            $summary.Add($line)
        }
        $summary.Add('```')
    }

    if ($exitCode -ne 0) {
        $summary.Add('')
        $summary.Add('The full build output is in the **Build with make.cmd** step and the **build-log** artifact.')
    }

    Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value ($summary -join [Environment]::NewLine) -Encoding utf8
}

if ($exitCode -ne 0) {
    exit $exitCode
}
exit 0
