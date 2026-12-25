function build {
    #requires -Version 7.7
    <#
.SYNOPSIS
    Builds and optionally deploys the Repeaters PWA projects.
.DESCRIPTION
    Runs under PowerShell 7.7.0+. Ensures the execution policy is RemoteSigned,
    makes GenXdev.PWA 3.45.0 available, prepares the working project
    configurations, and invokes Build-PWAProject. Deployment profiles and
    deployment are handled by the GenXdev.PWA DeploymentPlugin.
#>
    [CmdletBinding(DefaultParameterSetName = 'Default')]
    param (
        [Parameter(Mandatory = $false, Position = 0)]
        [string[]]$Project = @("*"),
        [switch]$Force,
        [Parameter(Mandatory = $true, ParameterSetName = 'Optimized')]
        [switch]$Optimized,
        [Parameter(Mandatory = $true, ParameterSetName = 'UnOptimized')]
        [switch]$UnOptimized,
        [switch]$Deploy,
        [Parameter(Mandatory = $false, Position = 1)]
        [string]$DeployProfile,
        [switch]$ChangeDeployProfile,
        [switch]$NonInteractive,
        [switch]$ShowToolCalls,
        [switch]$KeepProjectsBased
    )

    begin {

        Push-Location "$PSScriptRoot\.."
    }

    end {
        $workspaceRoot = [IO.Path]::GetFullPath("$PSScriptRoot\..")
        $failureMessage = $null
        $isBuildFailure = $false
        $verboseRequested = $PSBoundParameters.ContainsKey('Verbose') -and [bool]$PSBoundParameters['Verbose']
        if (-not $verboseRequested -and $VerbosePreference -notin @('SilentlyContinue', 'Ignore')) {
            $verboseRequested = $true
        }
        $VerbosePreference = 'SilentlyContinue'

        try {
            $projectsRoot = Join-Path $workspaceRoot 'projects'
            if (Test-Path -LiteralPath $projectsRoot -PathType Container) {
                foreach ($projectDirectory in @(Get-ChildItem -LiteralPath $projectsRoot -Directory)) {
                    $selected = $false
                    foreach ($pattern in @($Project)) {
                        if ($projectDirectory.Name -like $pattern) { $selected = $true; break }
                    }
                    if (-not $selected) { continue }

                    $defaultPwaPath = Join-Path $projectDirectory.FullName '.defaults-config/.PWA-configuration.json'
                    if (Test-Path -LiteralPath $defaultPwaPath -PathType Leaf) {
                        Copy-Item -LiteralPath $defaultPwaPath `
                            -Destination (Join-Path $projectDirectory.FullName '.PWA-configuration.json') -Force
                    }

                    $defaultRegistryPath = Join-Path $projectDirectory.FullName '.defaults-config/repeaters.json'
                    if (Test-Path -LiteralPath $defaultRegistryPath -PathType Leaf) {
                        Copy-Item -LiteralPath $defaultRegistryPath `
                            -Destination (Join-Path $projectDirectory.FullName 'repeaters.json') -Force
                    }
                }
            }

            $projectsDir = GenXdev\Expand-Path ".\Projects\"
            $configs = @(
                GenXdev\Find-Item @($Project | Microsoft.PowerShell.Core\ForEach-Object { "$projectsDir\$_\.PWA-configuration.json" }) -PassThru -NoRecurse |
                    Microsoft.PowerShell.Core\ForEach-Object FullName
            )

            if ($Optimized -and $UnOptimized) {
                throw 'Cannot specify both -Optimized and -UnOptimized.'
            }

            $params = GenXdev\Copy-IdenticalParamValues `
                -BoundParameters $PSBoundParameters `
                -FunctionName 'GenXdev.PWA\Build-PWAProject'
            $params.Remove('Verbose')
            if ($verboseRequested) { $params['Verbose'] = $true }

            $params.Remove('Optimized')
            $params.Remove('Unoptimized')
            $params.Remove('UnOptimized')
            if ($Optimized) {
                $params['Optimized'] = $true
            }
            elseif ($UnOptimized -or ($Deploy -and $NonInteractive -and
                    [string]::IsNullOrWhiteSpace($DeployProfile))) {
                $params['Unoptimized'] = $true
            }
            elseif (-not $Deploy -and -not $ChangeDeployProfile) {
                $params['Optimized'] = $true
            }

            $manageOnly = $ChangeDeployProfile -and -not $Deploy
            try {
                GenXdev.PWA\Build-PWAProject @params -Name $configs -ErrorAction Stop

                if ($manageOnly) {
                    Set-Location $workspaceRoot
                }
                else {
                    if ($Deploy) {
                        Write-Information "PWA projects deployed successfully."
                    }
                    else {
                        Write-Information "PWA projects built successfully."
                    }

                    Set-Location $workspaceRoot

                    if (Test-Path -LiteralPath (Join-Path $workspaceRoot 'build')) {
                        Get-ChildItem -LiteralPath (Join-Path $workspaceRoot 'build')
                    }
                }
            }
            catch {
                $failureMessage = $_.Exception.Message
                $isBuildFailure = $true
            }
        }
        catch {
            $failureMessage = $_.Exception.Message
        }
        finally {
            if ((Get-Location).Path -ne $workspaceRoot) {
                Set-Location $workspaceRoot -ErrorAction SilentlyContinue
            }
        }

        if ($null -ne $failureMessage) {
            if ($isBuildFailure) {
                Write-Information "There were built errors."
                Microsoft.PowerShell.Utility\Write-Error "Error building PWA projects: $failureMessage" -ErrorAction Stop
            }
            else {
                Microsoft.PowerShell.Utility\Write-Error $failureMessage -ErrorAction Stop
            }
        }
    }
}

$script:RepeatersRepositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))

function Initialize-RepeatersBranchTooling {
    Write-RepeatersSection 'Checking Git and GitHub CLI'
    try {
        GenXdev\EnsureGithubCLI -AutoConsent -AutoConsentAllPackages -ErrorAction Stop
    }
    catch {
        Stop-RepeatersWizardError -Title 'Git and GitHub CLI could not be prepared' -Message (
            "The helper tried to prepare Git and GitHub CLI with GenXdev\EnsureGithubCLI, but that failed.`n`n" +
            "Git is required for all branch helpers. This usually happens when there is no internet connection, WinGet is unavailable, or installation permission was declined.`n`n" +
            "Try running the command again in an elevated PowerShell terminal, or install Git for Windows from https://git-scm.com/download/win and then retry.`n`n" +
            "Details: $($_.Exception.Message)"
        ) -Code 'Could not prepare Git and GitHub CLI.'
    }

    $gitCommand = Get-Command git.exe -ErrorAction SilentlyContinue
    if (-not $gitCommand) { $gitCommand = Get-Command git -ErrorAction SilentlyContinue }
    if (-not $gitCommand) {
        Stop-RepeatersWizardError -Title 'Git is not available' -Message (
            "Git was still not found after running GenXdev\EnsureGithubCLI.`n`n" +
            "Install Git for Windows from https://git-scm.com/download/win, open a new PowerShell terminal, and run the command again."
        ) -Code 'Git is not available.'
    }
}

function ConvertTo-RepeatersMarkup {
    param([AllowNull()][string] $Value)
    if ($null -eq $Value) { return '' }
    return [Spectre.Console.Markup]::Escape($Value)
}

function Write-RepeatersBanner {
    param(
        [Parameter(Mandatory = $true)][string] $Title,
        [string] $Subtitle
    )

    $rule = [Spectre.Console.Rule]::new("[bold deepskyblue1]$(ConvertTo-RepeatersMarkup $Title)[/]")
    $rule.Style = [Spectre.Console.Style]::new([Spectre.Console.Color]::DeepSkyBlue1, $null, $null)
    [Spectre.Console.AnsiConsole]::Write($rule)
    if (-not [string]::IsNullOrWhiteSpace($Subtitle)) {
        GenXdev\Write-SpectreMarkupLine -Message "[grey]$(ConvertTo-RepeatersMarkup $Subtitle)[/]"
    }
    GenXdev\Write-SpectreLine
}

function Write-RepeatersSection {
    param([Parameter(Mandatory = $true)][string] $Title)
    GenXdev\Write-SpectreMarkupLine -Message "[bold deepskyblue1]$(ConvertTo-RepeatersMarkup $Title)[/]"
}

function Write-RepeatersPanel {
    param(
        [Parameter(Mandatory = $true)][string] $Title,
        [string] $Message,
        [ValidateSet('Info', 'Success', 'Warning', 'Error')]
        [string] $Kind = 'Info'
    )

    $colors = @{
        Info    = 'deepskyblue1'
        Success = 'green'
        Warning = 'yellow'
        Error   = 'red'
    }
    $color = $colors[$Kind]
    $content = [System.Collections.Generic.List[string]]::new()
    $content.Add("[bold $color]$(ConvertTo-RepeatersMarkup $Title)[/]")
    if (-not [string]::IsNullOrEmpty($Message)) {
        $content.Add('')
        $normalized = $Message.Replace("`r`n", "`n").Replace("`r", "`n")
        foreach ($line in ($normalized -split "`n")) {
            if ($line.Length -eq 0) { $content.Add('') }
            else { $content.Add((ConvertTo-RepeatersMarkup $line)) }
        }
    }
    $panel = [Spectre.Console.Panel]::new(($content -join "`n"))
    [Spectre.Console.AnsiConsole]::Write($panel)
    GenXdev\Write-SpectreLine
}

function Write-RepeatersRawLine {
    param([AllowNull()][string] $Line)
    if ($null -eq $Line) { return }
    [Spectre.Console.AnsiConsole]::WriteLine($Line)
}

function Stop-RepeatersWizardError {
    param(
        [Parameter(Mandatory = $true)][string] $Title,
        [Parameter(Mandatory = $true)][string] $Message,
        [string] $Code
    )

    Write-RepeatersPanel -Title $Title -Message $Message -Kind Error
    if ([string]::IsNullOrWhiteSpace($Code)) { $Code = $Title }
    throw $Code
}

function Test-RepeatersInteractive {
    try {
        return [Environment]::UserInteractive -and -not [Console]::IsInputRedirected
    }
    catch {
        return [Environment]::UserInteractive
    }
}

function Clear-RepeatersPendingInput {
    try {
        if (-not [Console]::IsInputRedirected) {
            while ([Console]::KeyAvailable) {
                $null = [Console]::ReadKey($true)
            }
        }
    }
    catch {
    }
}

function Invoke-RepeatersGit {
    param(
        [Parameter(Mandatory = $true)]
        [string[]] $Arguments,
        [switch] $AllowFailure,
        [string] $StandardInput
    )

    $startInfo = [System.Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = 'git'
    $startInfo.WorkingDirectory = $script:RepeatersRepositoryRoot
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.RedirectStandardInput = $PSBoundParameters.ContainsKey('StandardInput')
    $utf8 = [System.Text.UTF8Encoding]::new($false)
    $startInfo.StandardOutputEncoding = $utf8
    $startInfo.StandardErrorEncoding = $utf8
    if ($startInfo.RedirectStandardInput) {
        $startInfo.StandardInputEncoding = $utf8
    }
    $null = $startInfo.ArgumentList.Add('-C')
    $null = $startInfo.ArgumentList.Add($script:RepeatersRepositoryRoot)
    foreach ($argument in $Arguments) {
        $null = $startInfo.ArgumentList.Add([string]$argument)
    }

    try {
        $process = [System.Diagnostics.Process]::Start($startInfo)
    }
    catch {
        throw "Could not start Git. Check that Git is installed and available in PATH. $($_.Exception.Message)"
    }

    try {
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        if ($startInfo.RedirectStandardInput) {
            $process.StandardInput.Write($StandardInput)
            $process.StandardInput.Close()
        }
        $process.WaitForExit()
        $stdout = $stdoutTask.GetAwaiter().GetResult()
        $stderr = $stderrTask.GetAwaiter().GetResult()
        $exitCode = $process.ExitCode
    }
    finally {
        $process.Dispose()
    }

    $stdoutLines = [System.Collections.Generic.List[string]]::new()
    if (-not [string]::IsNullOrEmpty($stdout)) {
        foreach ($line in ($stdout -split "\r?\n")) { $stdoutLines.Add($line) }
        if ($stdoutLines.Count -gt 0 -and $stdoutLines[$stdoutLines.Count - 1] -eq '') {
            $stdoutLines.RemoveAt($stdoutLines.Count - 1)
        }
    }
    $stderrLines = [System.Collections.Generic.List[string]]::new()
    if (-not [string]::IsNullOrEmpty($stderr)) {
        foreach ($line in ($stderr -split "\r?\n")) { $stderrLines.Add($line) }
        if ($stderrLines.Count -gt 0 -and $stderrLines[$stderrLines.Count - 1] -eq '') {
            $stderrLines.RemoveAt($stderrLines.Count - 1)
        }
    }

    $stdoutText = $stdoutLines -join [Environment]::NewLine
    $stderrText = $stderrLines -join [Environment]::NewLine
    $combinedParts = [System.Collections.Generic.List[string]]::new()
    if (-not [string]::IsNullOrWhiteSpace($stdoutText)) { $combinedParts.Add($stdoutText) }
    if (-not [string]::IsNullOrWhiteSpace($stderrText)) { $combinedParts.Add($stderrText) }
    $combinedText = $combinedParts -join [Environment]::NewLine
    $result = [pscustomobject]@{
        ExitCode    = $exitCode
        Lines       = $stdoutLines.ToArray()
        ErrorLines  = $stderrLines.ToArray()
        Text        = $stdoutText
        ErrorText   = $stderrText
        CombinedText = $combinedText
    }

    if ($exitCode -ne 0 -and -not $AllowFailure) {
        throw "git $($Arguments -join ' ') failed with exit code $exitCode.`n$combinedText"
    }

    return $result
}

function Get-RepeatersGitErrorHint {
    param([AllowNull()][string] $Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return '' }

    if ($Text -match '(?i)(authentication failed|permission denied|could not read Username|could not read Password|terminal prompts disabled|unable to access|Could not resolve host|Connection refused|timed out|The remote end hung up|network is unreachable)') {
        return 'Git could not reach the remote repository. Check your internet connection and that you are signed in to GitHub, then try again.'
    }
    if ($Text -match '(?i)(stale info|force-with-lease)') {
        return 'The remote branch changed after Git checked it. The push was refused without overwriting anything. Run the command again to review the new remote state.'
    }
    if ($Text -match '(?i)(non-fast-forward|fetch first|Updates were rejected|rejected.*failed to push)') {
        return 'The remote branch has commits that your local branch does not have. Pull or rebase your branch onto the remote branch before pushing again, or use -ForceWithLease only if you intentionally rewrote your own branch.'
    }
    if ($Text -match '(?i)(not possible to fast-forward|cannot fast-forward)') {
        return 'The local branch and remote branch have different commits. The local branch cannot be updated with a fast-forward pull. This usually means commits were made directly on the protected main branch; ask a maintainer or follow the recovery steps in docs/git-reference-contributers-workflow.md.'
    }
    if ($Text -match '(?i)index\.lock') {
        return 'Another Git process is busy writing to this repository. Close Git operations in your editor or wait for the other Git command to finish, then try again.'
    }
    if ($Text -match '(?i)(Please tell me who you are|Author identity unknown|unable to auto-detect email)') {
        return 'Git does not know your name or email yet. Configure them with git config user.name "Your Name" and git config user.email "you@example.com".'
    }
    if ($Text -match '(?i)(would be overwritten by checkout|untracked working tree files would be overwritten)') {
        return 'A file on disk is in the way of switching branches. Git refused to overwrite it. Move, commit, or remove that file, then try again.'
    }
    if ($Text -match '(?i)(already exists)') {
        return 'A branch or reference with that name already exists. Choose a different topic or remove the existing branch first.'
    }
    if ($Text -match '(?i)not a git repository') {
        return 'Git does not see this folder as a Git repository. Make sure the Repeaters checkout is intact.'
    }
    return ''
}

function Stop-RepeatersGitError {
    param(
        [Parameter(Mandatory = $true)][string] $Action,
        [string[]] $Arguments = @(),
        [Parameter(Mandatory = $true)][object] $Result,
        [string] $Additional
    )

    $lines = [System.Collections.Generic.List[string]]::new()
    if ($Arguments.Count -gt 0) {
        $lines.Add("Command: git $($Arguments -join ' ')")
        $lines.Add('')
    }
    $details = ''
    if ($Result.PSObject.Properties['CombinedText']) { $details = $Result.CombinedText }
    elseif ($Result.PSObject.Properties['ErrorText']) { $details = $Result.ErrorText }
    if (-not [string]::IsNullOrWhiteSpace($details)) {
        foreach ($line in ($details.Trim() -split "\r?\n")) { $lines.Add($line) }
        $lines.Add('')
    }
    if (-not [string]::IsNullOrWhiteSpace($Additional)) {
        foreach ($line in ($Additional.Trim() -split "\r?\n")) { $lines.Add($line) }
        $lines.Add('')
    }
    $hint = Get-RepeatersGitErrorHint -Text $details
    if (-not [string]::IsNullOrWhiteSpace($hint)) {
        $lines.Add("What this means: $hint")
    }
    Stop-RepeatersWizardError -Title "Git could not $Action" -Message ($lines -join "`n") -Code "Git failed while trying to $Action."
}

function Invoke-RepeatersGitChecked {
    param(
        [Parameter(Mandatory = $true)][string] $Action,
        [Parameter(Mandatory = $true)][string[]] $Arguments,
        [string] $StandardInput
    )

    $callParams = @{ Arguments = $Arguments; AllowFailure = $true }
    if ($PSBoundParameters.ContainsKey('StandardInput')) {
        $callParams.StandardInput = $StandardInput
    }
    $result = Invoke-RepeatersGit @callParams
    if ($result.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action $Action -Arguments $Arguments -Result $result
    }
    return $result
}

function Get-RepeatersGitConfigValue {
    param([Parameter(Mandatory = $true)][string] $Key)

    $result = Invoke-RepeatersGit -Arguments @('config', '--get', $Key) -AllowFailure
    if ($result.ExitCode -ne 0 -or $result.Lines.Count -eq 0) { return $null }
    $value = $result.Lines[0].Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return $null }
    return $value
}

function ConvertTo-RepeatersGitBranchSegment {
    param(
        [Parameter(Mandatory = $true)][string] $Value,
        [Parameter(Mandatory = $true)][string] $Name
    )

    $trimmed = $Value.Trim()
    if ($trimmed -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') {
        throw "Invalid $Name '$Value'. Use letters, digits, dots, underscores, or hyphens."
    }
    return $trimmed
}

function Test-RepeatersGitBranchNameFormat {
    param([Parameter(Mandatory = $true)][string] $Branch)
    $result = Invoke-RepeatersGit -Arguments @('check-ref-format', '--branch', $Branch) -AllowFailure
    return $result.ExitCode -eq 0
}

function Get-RepeatersOwnerInfo {
    param([string] $Owner)

    if (-not [string]::IsNullOrWhiteSpace($Owner)) {
        $name = ConvertTo-RepeatersGitBranchSegment -Value $Owner -Name 'owner'
        if (-not (Test-RepeatersGitBranchNameFormat -Branch "$name/probe")) {
            throw "Invalid owner '$Owner'. Git cannot use it in a branch name."
        }
        return [pscustomobject]@{
            Name    = $name
            Source  = 'the -Owner parameter'
            Skipped = @()
        }
    }

    $skipped = [System.Collections.Generic.List[string]]::new()
    foreach ($key in @('repeaters.owner', 'github.user', 'user.name')) {
        $value = Get-RepeatersGitConfigValue -Key $key
        if ($null -eq $value) { continue }
        if ($value -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$' -or
            -not (Test-RepeatersGitBranchNameFormat -Branch "$value/probe")) {
            $skipped.Add("$key = '$value'")
            continue
        }
        return [pscustomobject]@{
            Name    = $value
            Source  = "Git config '$key'"
            Skipped = $skipped.ToArray()
        }
    }

    $lines = [System.Collections.Generic.List[string]]::new()
    $lines.Add('Could not choose an owner name for branch names.')
    $lines.Add('')
    $lines.Add('The helpers checked these Git settings:')
    $lines.Add('  repeaters.owner')
    $lines.Add('  github.user')
    $lines.Add('  user.name')
    if ($skipped.Count -gt 0) {
        $lines.Add('')
        $lines.Add('These values were ignored because they cannot be used safely in a branch name:')
        foreach ($value in $skipped) { $lines.Add("  $value") }
    }
    $lines.Add('')
    $lines.Add('Fix it by running:')
    $lines.Add('  git config --global github.user <your-github-username>')
    $lines.Add('')
    $lines.Add('Or pass -Owner <name> to the command.')
    Stop-RepeatersWizardError -Title 'Branch owner not found' -Message ($lines -join "`n") -Code 'Could not determine a branch owner from Git.'
}

function Get-RepeatersGitInProgress {
    $gitDirResult = Invoke-RepeatersGit -Arguments @('rev-parse', '--absolute-git-dir') -AllowFailure
    if ($gitDirResult.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action 'open the repository' -Arguments @('rev-parse', '--absolute-git-dir') -Result $gitDirResult
    }
    $gitDir = $gitDirResult.Lines[0].Trim()
    $checks = @(
        @{ Path = 'rebase-merge'; Description = 'a rebase is in progress' },
        @{ Path = 'rebase-apply'; Description = 'a rebase or git am operation is in progress' },
        @{ Path = 'MERGE_HEAD'; Description = 'a merge is in progress' },
        @{ Path = 'CHERRY_PICK_HEAD'; Description = 'a cherry-pick is in progress' },
        @{ Path = 'REVERT_HEAD'; Description = 'a revert is in progress' },
        @{ Path = 'BISECT_LOG'; Description = 'a git bisect is in progress' },
        @{ Path = 'index.lock'; Description = 'another Git command is currently using this repository (index.lock exists)' }
    )
    foreach ($check in $checks) {
        if (Test-Path -LiteralPath (Join-Path $gitDir $check.Path)) {
            return $check.Description
        }
    }
    return $null
}

function Assert-RepeatersNoGitOperation {
    $operation = Get-RepeatersGitInProgress
    if ($null -ne $operation) {
        Stop-RepeatersWizardError -Title 'Git is busy with another operation' -Message (
            "Git detected that $operation.`n`nNothing was changed.`n`nFinish or abort that operation in VS Code or your terminal first, then run this command again."
        ) -Code 'Git has an operation in progress.'
    }
}

function Get-RepeatersWorkingTreeState {
    $result = Invoke-RepeatersGitChecked -Action 'read the working tree status' -Arguments @('status', '--porcelain=v1', '--untracked-files=all')
    $entries = [System.Collections.Generic.List[object]]::new()
    $unmergedCodes = @('DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU')
    foreach ($line in $result.Lines) {
        if ([string]::IsNullOrWhiteSpace($line) -or $line.Length -lt 3) { continue }
        $status = $line.Substring(0, 2)
        $path = $line.Substring(3)
        $untracked = $status -eq '??'
        $unmerged = $unmergedCodes -contains $status
        $staged = (-not $untracked) -and (-not $unmerged) -and $status[0] -ne ' ' -and $status[0] -ne '?'
        $unstaged = (-not $untracked) -and (-not $unmerged) -and $status[1] -ne ' ' -and $status[1] -ne '?'
        $entries.Add([pscustomobject]@{
            Status           = $status
            Path             = $path
            Staged           = $staged
            Unstaged         = $unstaged
            Untracked        = $untracked
            Unmerged         = $unmerged
            PartiallyStaged  = $staged -and $unstaged
        })
    }
    $array = $entries.ToArray()
    $hasStaged = @($array | Where-Object { $_.Staged }).Count -gt 0
    $hasUnstaged = @($array | Where-Object { $_.Unstaged }).Count -gt 0
    $hasUntracked = @($array | Where-Object { $_.Untracked }).Count -gt 0
    $hasUnmerged = @($array | Where-Object { $_.Unmerged }).Count -gt 0
    $hasPartial = @($array | Where-Object { $_.PartiallyStaged }).Count -gt 0
    return [pscustomobject]@{
        Entries          = $array
        StagedEntries    = @($array | Where-Object { $_.Staged })
        UnstagedEntries  = @($array | Where-Object { $_.Unstaged })
        UntrackedEntries = @($array | Where-Object { $_.Untracked })
        UnmergedEntries  = @($array | Where-Object { $_.Unmerged })
        HasStaged        = $hasStaged
        HasUnstaged      = $hasUnstaged
        HasUntracked     = $hasUntracked
        HasUnmerged      = $hasUnmerged
        HasTrackedChanges = $hasStaged -or $hasUnstaged
        HasPartialStaging = $hasPartial
        HasAnyChanges    = $hasStaged -or $hasUnstaged -or $hasUntracked -or $hasUnmerged
        IsClean          = -not ($hasStaged -or $hasUnstaged -or $hasUntracked -or $hasUnmerged)
    }
}

function Get-RepeatersWorkingTreeSignature {
    param([Parameter(Mandatory = $true)][object] $State)
    return (($State.Entries | ForEach-Object { "$($_.Status)|$($_.Path)" }) -join "`n")
}

function Assert-RepeatersWorkingTreeUnchanged {
    param(
        [Parameter(Mandatory = $true)][object] $State,
        [Parameter(Mandatory = $true)][AllowEmptyString()][string] $ExpectedSignature,
        [Parameter(Mandatory = $true)][string] $Action
    )
    $current = Get-RepeatersWorkingTreeState
    if ((Get-RepeatersWorkingTreeSignature -State $current) -ne $ExpectedSignature) {
        Stop-RepeatersWizardError -Title 'Your files changed while the wizard was open' -Message (
            "The files in your working folder changed after the wizard inspected them.`n`n" +
            "To protect your work, the helper did not $Action and made no changes.`n`n" +
            "Wait for your editor to finish saving, then run the command again."
        ) -Code 'Working tree changed during wizard.'
    }
    return $current
}

function Write-RepeatersWorkingTreeReport {
    param(
        [Parameter(Mandatory = $true)][object] $State,
        [string] $Title = 'Changes in your working folder'
    )

    if (-not $State.HasAnyChanges) {
        Write-RepeatersPanel -Title 'Working folder is clean' -Message 'Git sees no modified or new files.' -Kind Success
        return
    }

    GenXdev\Write-SpectreMarkupLine -Message "[bold]$(ConvertTo-RepeatersMarkup $Title)[/]"
    GenXdev\Write-SpectreMarkupLine -Message '[grey]Status legend: M=modified, A=added, D=deleted, R=renamed, ??=new/untracked.[/]'
    foreach ($entry in $State.Entries) {
        $safePath = ConvertTo-RepeatersMarkup $entry.Path
        $safeStatus = ConvertTo-RepeatersMarkup $entry.Status
        if ($entry.Unmerged) {
            GenXdev\Write-SpectreMarkupLine -Message "[red]  CONFLICT  $safeStatus $safePath — unresolved conflict, resolve this file first[/]"
        }
        elseif ($entry.PartiallyStaged) {
            GenXdev\Write-SpectreMarkupLine -Message "[magenta]  PARTIAL   $safeStatus $safePath — some changes staged, some not[/]"
        }
        elseif ($entry.Staged) {
            GenXdev\Write-SpectreMarkupLine -Message "[green]  STAGED    $safeStatus $safePath — ready for the next commit[/]"
        }
        elseif ($entry.Untracked) {
            GenXdev\Write-SpectreMarkupLine -Message "[cyan]  NEW       $safeStatus $safePath — new file, not tracked by Git yet[/]"
        }
        else {
            GenXdev\Write-SpectreMarkupLine -Message "[yellow]  MODIFIED  $safeStatus $safePath — changed, not staged yet[/]"
        }
    }
    GenXdev\Write-SpectreLine
}

function Get-RepeatersClipboardText {
    if (-not (Get-Command Get-Clipboard -ErrorAction SilentlyContinue)) { return $null }
    try {
        $text = Get-Clipboard -Raw -ErrorAction Stop
        if ([string]::IsNullOrWhiteSpace($text)) { return $null }
        return $text.Trim()
    }
    catch {
        return $null
    }
}

function Read-RepeatersSpectreSelection {
    param(
        [Parameter(Mandatory = $true)][string] $Title,
        [Parameter(Mandatory = $true)][string[]] $Choices,
        [string] $Default
    )

    $prompt = [Spectre.Console.SelectionPrompt[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    $prompt.Title = $Title
    foreach ($choice in $Choices) {
        $null = $prompt.AddChoice($choice)
    }
    if (-not [string]::IsNullOrWhiteSpace($Default) -and $Choices -contains $Default) {
        $prompt.DefaultValue = $Default
    }

    $selected = GenXdev\Invoke-SpectrePrompt -Prompt $prompt
    Clear-RepeatersPendingInput
    if ($null -eq $selected) {
        throw 'Selection prompt did not return a choice.'
    }
    return $selected
}

function Read-RepeatersSpectreText {
    param(
        [Parameter(Mandatory = $true)][string] $Title,
        [switch] $AllowEmpty
    )

    $prompt = [Spectre.Console.TextPrompt[string]]::new($Title, [System.StringComparer]::OrdinalIgnoreCase)
    $prompt.AllowEmpty = [bool]$AllowEmpty

    $value = GenXdev\Invoke-SpectrePrompt -Prompt $prompt
    Clear-RepeatersPendingInput
    if ($null -eq $value) {
        throw 'Text prompt did not return a value.'
    }
    return "$value".Trim()
}

function Confirm-RepeatersAction {
    param(
        [Parameter(Mandatory = $true)][string] $Title,
        [bool] $Default = $true
    )

    $defaultChoice = if ($Default) { 'Yes' } else { 'No' }
    $choice = Read-RepeatersSpectreSelection -Title $Title -Choices @('Yes', 'No') -Default $defaultChoice
    return $choice -eq 'Yes'
}

function Read-RepeatersMultilineText {
    param([Parameter(Mandatory = $true)][string] $Title)

    Write-RepeatersPanel -Title $Title -Message (
        "Paste or type your message. It can span multiple lines.`n`nWhen you are finished, enter a line containing only a single period (.) and press Enter."
    ) -Kind Info
    $lines = [System.Collections.Generic.List[string]]::new()
    while ($true) {
        $line = [System.Console]::ReadLine()
        if ($null -eq $line -or $line -eq '.') { break }
        $lines.Add($line)
    }
    Clear-RepeatersPendingInput
    return ($lines -join "`n").Trim()
}

function Read-RepeatersCommitMessage {
    param([string] $ProvidedMessage)

    if (-not [string]::IsNullOrWhiteSpace($ProvidedMessage)) {
        return $ProvidedMessage.Trim()
    }

    $clipboard = Get-RepeatersClipboardText
    while ($true) {
        $choices = [System.Collections.Generic.List[string]]::new()
        if ($null -ne $clipboard) {
            Write-RepeatersPanel -Title 'Clipboard text' -Message $clipboard -Kind Info
            $choices.Add('Use clipboard text as commit message')
        }
        $choices.Add('Type a single-line commit message')
        $choices.Add('Paste a multiline commit message')
        $choices.Add('Abort without changing anything')

        $defaultChoice = if ($null -ne $clipboard) { 'Use clipboard text as commit message' } else { 'Type a single-line commit message' }
        $choice = Read-RepeatersSpectreSelection -Title 'What commit message should be used?' -Choices $choices.ToArray() -Default $defaultChoice
        switch ($choice) {
            'Use clipboard text as commit message' {
                return $clipboard
            }
            'Type a single-line commit message' {
                $message = Read-RepeatersSpectreText -Title '[yellow]Commit message[/]'
                if (-not [string]::IsNullOrWhiteSpace($message)) { return $message }
            }
            'Paste a multiline commit message' {
                $message = Read-RepeatersMultilineText -Title 'Multiline commit message'
                if (-not [string]::IsNullOrWhiteSpace($message)) { return $message }
                Write-RepeatersPanel -Title 'Empty commit message' -Message 'No message was entered. Choose an option and try again.' -Kind Warning
            }
            'Abort without changing anything' {
                return $null
            }
        }
    }
}

function Get-RepeatersGitPath {
    param([Parameter(Mandatory = $true)][string] $Name)
    $result = Invoke-RepeatersGit -Arguments @('rev-parse', '--git-path', $Name) -AllowFailure
    if ($result.ExitCode -ne 0 -or $result.Lines.Count -eq 0) { return $null }
    $path = $result.Lines[0].Trim()
    if (-not [System.IO.Path]::IsPathRooted($path)) {
        $path = [System.IO.Path]::GetFullPath((Join-Path $script:RepeatersRepositoryRoot $path))
    }
    return $path
}

function Backup-RepeatersGitIndex {
    $lockPath = Get-RepeatersGitPath -Name 'index.lock'
    if ($null -ne $lockPath -and (Test-Path -LiteralPath $lockPath)) {
        Stop-RepeatersWizardError -Title 'Git is busy' -Message 'Another Git command is holding index.lock. Nothing was changed. Close other Git operations and try again.' -Code 'Git index is locked.'
    }
    $indexPath = Get-RepeatersGitPath -Name 'index'
    if ([string]::IsNullOrWhiteSpace($indexPath)) {
        Stop-RepeatersWizardError -Title 'Could not locate the Git index' -Message 'Git did not report its index file location. Nothing was changed.' -Code 'Could not locate Git index.'
    }
    $existed = Test-Path -LiteralPath $indexPath -PathType Leaf
    $backupPath = $null
    if ($existed) {
        $backupPath = Join-Path ([System.IO.Path]::GetTempPath()) ("repeaters-git-index-" + [guid]::NewGuid().ToString('N') + '.bak')
        Copy-Item -LiteralPath $indexPath -Destination $backupPath -Force
    }
    return [pscustomobject]@{
        IndexPath  = $indexPath
        Existed    = $existed
        BackupPath = $backupPath
    }
}

function Restore-RepeatersGitIndex {
    param([Parameter(Mandatory = $true)][object] $Backup)
    try {
        if ($Backup.Existed) {
            if ($Backup.BackupPath -and (Test-Path -LiteralPath $Backup.BackupPath)) {
                Copy-Item -LiteralPath $Backup.BackupPath -Destination $Backup.IndexPath -Force
            }
        }
        else {
            if (Test-Path -LiteralPath $Backup.IndexPath) {
                Remove-Item -LiteralPath $Backup.IndexPath -Force
            }
        }
    }
    catch {
        Write-RepeatersPanel -Title 'Could not restore staging state' -Message "Git could not restore the previous staging state: $($_.Exception.Message)" -Kind Warning
    }
}

function Remove-RepeatersGitIndexBackup {
    param([AllowNull()][object] $Backup)
    if ($null -eq $Backup -or [string]::IsNullOrWhiteSpace($Backup.BackupPath)) { return }
    try {
        if (Test-Path -LiteralPath $Backup.BackupPath) {
            Remove-Item -LiteralPath $Backup.BackupPath -Force
        }
    }
    catch {
    }
}

function Get-RepeatersLocalBranchSha {
    param([Parameter(Mandatory = $true)][string] $Branch)
    $result = Invoke-RepeatersGit -Arguments @('rev-parse', '--verify', "refs/heads/$Branch") -AllowFailure
    if ($result.ExitCode -ne 0 -or $result.Lines.Count -eq 0) { return $null }
    return $result.Lines[0].Trim()
}

function Get-RepeatersRemoteBranchSha {
    param(
        [Parameter(Mandatory = $true)][string] $Remote,
        [Parameter(Mandatory = $true)][string] $Branch
    )
    $arguments = @('ls-remote', '--heads', $Remote, "refs/heads/$Branch")
    $result = Invoke-RepeatersGit -Arguments $arguments -AllowFailure
    if ($result.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action "check branch '$Branch' on remote '$Remote'" -Arguments $arguments -Result $result
    }
    $line = $result.Lines | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -First 1
    if ($null -eq $line) { return $null }
    return ($line -split "`t", 2)[0].Trim()
}

function Get-RepeatersDefaultBranch {
    param([string] $Remote = 'origin')

    $result = Invoke-RepeatersGit -Arguments @('symbolic-ref', '--quiet', '--short', "refs/remotes/$Remote/HEAD") -AllowFailure
    if ($result.ExitCode -eq 0 -and $result.Lines.Count -gt 0) {
        $branch = $result.Lines[0].Trim()
        if ($branch.StartsWith("$Remote/")) { $branch = $branch.Substring($Remote.Length + 1) }
        if (-not [string]::IsNullOrWhiteSpace($branch)) { return $branch }
    }

    $remoteHead = Invoke-RepeatersGit -Arguments @('ls-remote', '--symref', $Remote, 'HEAD') -AllowFailure
    if ($remoteHead.ExitCode -eq 0) {
        foreach ($line in $remoteHead.Lines) {
            if ($line -match '^ref: refs/heads/(?<name>\S+)\s+HEAD$') {
                return $Matches['name']
            }
        }
    }

    foreach ($candidate in @('main', 'master')) {
        if ($null -ne (Get-RepeatersLocalBranchSha -Branch $candidate)) { return $candidate }
    }

    return 'main'
}

function Get-RepeatersCurrentBranch {
    $result = Invoke-RepeatersGit -Arguments @('branch', '--show-current')
    if ($result.Lines.Count -eq 0) { return '' }
    return $result.Lines[0].Trim()
}

function Get-RepeatersHeadSha {
    $result = Invoke-RepeatersGit -Arguments @('rev-parse', '--verify', 'HEAD') -AllowFailure
    if ($result.ExitCode -ne 0 -or $result.Lines.Count -eq 0) { return $null }
    return $result.Lines[0].Trim()
}

function Confirm-RepeatersCommitObject {
    param([AllowNull()][string] $Sha)
    if ([string]::IsNullOrWhiteSpace($Sha)) { return $false }
    $result = Invoke-RepeatersGit -Arguments @('cat-file', '-e', "$Sha^{commit}") -AllowFailure
    return $result.ExitCode -eq 0
}

function Ensure-RepeatersRemoteCommitObject {
    param(
        [Parameter(Mandatory = $true)][string] $Remote,
        [Parameter(Mandatory = $true)][string] $Branch,
        [AllowNull()][string] $Sha
    )
    if ([string]::IsNullOrWhiteSpace($Sha)) { return }
    if (Confirm-RepeatersCommitObject -Sha $Sha) { return }
    $arguments = @('fetch', '--quiet', $Remote, "refs/heads/$Branch")
    $result = Invoke-RepeatersGit -Arguments $arguments -AllowFailure
    if ($result.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action "fetch branch '$Branch' from remote '$Remote' to inspect it" -Arguments $arguments -Result $result
    }
    if (-not (Confirm-RepeatersCommitObject -Sha $Sha)) {
        Stop-RepeatersWizardError -Title 'Remote commit not available' -Message "Git could not retrieve commit $Sha from remote branch '$Remote/$Branch'. Check your connection and try again." -Code 'Remote commit not available.'
    }
}

function Test-RepeatersGitAncestor {
    param(
        [Parameter(Mandatory = $true)][string] $Ancestor,
        [Parameter(Mandatory = $true)][string] $Descendant
    )
    $arguments = @('merge-base', '--is-ancestor', $Ancestor, $Descendant)
    $result = Invoke-RepeatersGit -Arguments $arguments -AllowFailure
    if ($result.ExitCode -eq 0) { return $true }
    if ($result.ExitCode -eq 1) { return $false }
    Stop-RepeatersGitError -Action "compare commits '$Ancestor' and '$Descendant'" -Arguments $arguments -Result $result
}

function Get-RepeatersBranchComparison {
    param(
        [AllowNull()][string] $LocalSha,
        [AllowNull()][string] $RemoteSha
    )
    if ([string]::IsNullOrWhiteSpace($RemoteSha)) { return 'Absent' }
    if ([string]::IsNullOrWhiteSpace($LocalSha)) { return 'Unknown' }
    if ($LocalSha -eq $RemoteSha) { return 'Same' }
    if (-not (Confirm-RepeatersCommitObject -Sha $RemoteSha)) { return 'Unknown' }
    if (-not (Confirm-RepeatersCommitObject -Sha $LocalSha)) { return 'Unknown' }
    if (Test-RepeatersGitAncestor -Ancestor $RemoteSha -Descendant $LocalSha) { return 'Ahead' }
    if (Test-RepeatersGitAncestor -Ancestor $LocalSha -Descendant $RemoteSha) { return 'Behind' }
    return 'Diverged'
}

function Get-RepeatersMergePreview {
    param(
        [Parameter(Mandatory = $true)][string] $BaseSha,
        [Parameter(Mandatory = $true)][string] $HeadSha
    )

    $arguments = @('merge-tree', '--write-tree', '--name-only', $BaseSha, $HeadSha)
    $result = Invoke-RepeatersGit -Arguments $arguments -AllowFailure
    if ($result.ExitCode -ne 0 -and $result.ExitCode -ne 1) {
        if ($result.CombinedText -match '(?i)usage: git merge-tree|unknown option|--write-tree') {
            return [pscustomobject]@{
                Supported     = $false
                HasConflicts  = $false
                ConflictPaths = @()
                TreeSha       = $null
            }
        }
        Stop-RepeatersGitError -Action "simulate merging '$HeadSha' into '$BaseSha'" -Arguments $arguments -Result $result
    }

    $lines = @($result.Lines)
    $treeSha = if ($lines.Count -gt 0) { $lines[0].Trim() } else { $null }
    $conflictPaths = [System.Collections.Generic.List[string]]::new()
    if ($result.ExitCode -eq 1) {
        for ($index = 1; $index -lt $lines.Count; $index++) {
            $line = $lines[$index]
            if ([string]::IsNullOrWhiteSpace($line)) { break }
            $conflictPaths.Add($line.Trim())
        }
    }

    return [pscustomobject]@{
        Supported     = $true
        HasConflicts  = $result.ExitCode -eq 1
        ConflictPaths = $conflictPaths.ToArray()
        TreeSha       = $treeSha
    }
}

function Get-RepeatersAlreadyMergedCommits {
    param(
        [Parameter(Mandatory = $true)][string] $UpstreamSha,
        [Parameter(Mandatory = $true)][string] $HeadSha
    )

    $result = Invoke-RepeatersGit -Arguments @('cherry', '-v', $UpstreamSha, $HeadSha) -AllowFailure
    if ($result.ExitCode -ne 0) { return @() }
    $commits = [System.Collections.Generic.List[string]]::new()
    foreach ($line in $result.Lines) {
        if ($line -match '^-\s+(?<sha>[0-9a-f]+)\s+(?<subject>.*)$') {
            $shortSha = $Matches['sha']
            if ($shortSha.Length -gt 7) { $shortSha = $shortSha.Substring(0, 7) }
            $commits.Add("$shortSha $($Matches['subject'])".TrimEnd())
        }
    }
    return $commits.ToArray()
}

function Get-RepeatersBranchMergeState {
    param(
        [Parameter(Mandatory = $true)][string] $DefaultSha,
        [Parameter(Mandatory = $true)][string] $BranchSha
    )

    if (Test-RepeatersGitAncestor -Ancestor $BranchSha -Descendant $DefaultSha) { return 'Merged' }
    $preview = Get-RepeatersMergePreview -BaseSha $DefaultSha -HeadSha $BranchSha
    if (-not $preview.Supported) { return 'Unknown' }
    if ($preview.HasConflicts) { return 'NotMerged' }
    $treeResult = Invoke-RepeatersGitChecked -Action "read the tree of commit '$DefaultSha'" -Arguments @('rev-parse', "$DefaultSha^{tree}")
    $defaultTree = $treeResult.Lines[0].Trim()
    if ($preview.TreeSha -eq $defaultTree) { return 'SquashMerged' }
    return 'NotMerged'
}

function Get-RepeatersCommitCount {
    param([Parameter(Mandatory = $true)][string] $Range)
    $arguments = @('rev-list', '--count', $Range)
    $result = Invoke-RepeatersGit -Arguments $arguments -AllowFailure
    if ($result.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action "count commits in '$Range'" -Arguments $arguments -Result $result
    }
    $value = 0
    if ($result.Lines.Count -gt 0) { $null = [int]::TryParse($result.Lines[0].Trim(), [ref]$value) }
    return $value
}

function Get-RepeatersCommitLines {
    param(
        [Parameter(Mandatory = $true)][string] $Range,
        [int] $MaxCount = 10
    )
    $arguments = @('log', '--oneline', '--decorate=no', "--max-count=$MaxCount", $Range)
    $result = Invoke-RepeatersGit -Arguments $arguments -AllowFailure
    if ($result.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action "list commits in '$Range'" -Arguments $arguments -Result $result
    }
    return $result.Lines
}

function Write-RepeatersCommitList {
    param(
        [Parameter(Mandatory = $true)][string] $Range,
        [string] $Title = 'Commits involved'
    )
    $lines = @(Get-RepeatersCommitLines -Range $Range)
    if ($lines.Count -eq 0) { return }
    $messageLines = [System.Collections.Generic.List[string]]::new()
    foreach ($line in $lines) { $messageLines.Add("  $line") }
    Write-RepeatersPanel -Title $Title -Message ($messageLines -join "`n") -Kind Info
}

function Get-RepeatersCommitIdentity {
    $name = Get-RepeatersGitConfigValue -Key 'user.name'
    $email = Get-RepeatersGitConfigValue -Key 'user.email'
    return [pscustomobject]@{
        Name       = $name
        Email      = $email
        IsComplete = (-not [string]::IsNullOrWhiteSpace($name)) -and (-not [string]::IsNullOrWhiteSpace($email))
    }
}

function Assert-RepeatersCommitIdentity {
    $identity = Get-RepeatersCommitIdentity
    if (-not $identity.IsComplete) {
        $lines = [System.Collections.Generic.List[string]]::new()
        $lines.Add('Git does not know who should be listed as the author of the commit.')
        $lines.Add('')
        $lines.Add('Set your identity once by running these commands:')
        $lines.Add('  git config user.name "Your Name"')
        $lines.Add('  git config user.email "you@example.com"')
        $lines.Add('')
        $lines.Add('Nothing was staged, committed, or pushed.')
        Stop-RepeatersWizardError -Title 'Git author name or email is missing' -Message ($lines -join "`n") -Code 'Git author identity is not configured.'
    }
    return $identity
}

function Get-RepeatersWorktreePathsForBranch {
    param([Parameter(Mandatory = $true)][string] $Branch)
    $result = Invoke-RepeatersGitChecked -Action 'list Git worktrees' -Arguments @('worktree', 'list', '--porcelain')
    $paths = [System.Collections.Generic.List[string]]::new()
    $currentPath = $null
    foreach ($line in $result.Lines) {
        if ($line.StartsWith('worktree ')) {
            $currentPath = $line.Substring('worktree '.Length).Trim()
            continue
        }
        if ($line -eq "branch refs/heads/$Branch" -and -not [string]::IsNullOrWhiteSpace($currentPath)) {
            $paths.Add($currentPath)
        }
        if ([string]::IsNullOrWhiteSpace($line)) { $currentPath = $null }
    }
    return $paths.ToArray()
}

function Restore-RepeatersStashedChanges {
    param(
        [Parameter(Mandatory = $true)][string] $StashOid,
        [Parameter(Mandatory = $true)][string] $TargetDescription
    )
    Write-RepeatersSection "Restoring your saved changes on $TargetDescription"
    $result = Invoke-RepeatersGit -Arguments @('stash', 'pop', '--index') -AllowFailure
    if ($result.ExitCode -ne 0) {
        Write-RepeatersPanel -Title 'Changes still saved in Git stash' -Message (
            "The branch action finished, but Git could not restore your saved changes cleanly on $TargetDescription.`n`n" +
            "Your changes are still stored safely in the Git stash (commit $StashOid).`n`n" +
            "What to do:`n" +
            "  1. Run 'git status' to see any conflicts or changed files.`n" +
            "  2. Resolve conflicts if Git shows any.`n" +
            "  3. After you are happy, run 'git stash drop' to remove the saved copy.`n`n" +
            "Git said:`n$($result.CombinedText.Trim())"
        ) -Kind Warning
        return $false
    }
    Write-RepeatersPanel -Title 'Your changes are restored' -Message "Your saved changes were restored on $TargetDescription." -Kind Success
    return $true
}

function Open-RepeatersPullRequestPage {
    param([Parameter(Mandatory = $true)][string] $Url)

    Write-RepeatersPanel -Title 'Pull request page' -Message $Url -Kind Info
    if ($env:CI -or -not (Test-RepeatersInteractive)) { return }
    if (-not (Confirm-RepeatersAction -Title 'Open the pull request page in your browser?' -Default $true)) { return }

    try {
        GenXdev\Open-Webbrowser -SideBySide -RestoreFocus:$false $Url
    }
    catch {
        Write-RepeatersPanel -Title 'Could not open browser' -Message 'Open the pull request page URL shown above manually in your browser.' -Kind Warning
    }
}

function Invoke-RepeatersBranchPush {
    param(
        [Parameter(Mandatory = $true)][string] $Branch,
        [Parameter(Mandatory = $true)][string] $Remote,
        [Parameter(Mandatory = $true)][string] $DefaultBranch,
        [bool] $UseForceWithLease = $false,
        [AllowNull()][string] $ExpectedRemoteSha
    )

    $pushArguments = @('push', '-u')
    if ($UseForceWithLease -and -not [string]::IsNullOrWhiteSpace($ExpectedRemoteSha)) {
        $pushArguments += "--force-with-lease=refs/heads/${Branch}:${ExpectedRemoteSha}"
    }
    $pushArguments += @($Remote, $Branch)

    Write-RepeatersSection "Pushing branch '$Branch' to '$Remote'"
    $result = Invoke-RepeatersGit -Arguments $pushArguments -AllowFailure
    if (-not [string]::IsNullOrWhiteSpace($result.CombinedText)) {
        foreach ($line in ($result.CombinedText -split "\r?\n")) {
            Write-RepeatersRawLine -Line $line
        }
        GenXdev\Write-SpectreLine
    }
    if ($result.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action "push branch '$Branch' to remote '$Remote'" -Arguments $pushArguments -Result $result -Additional (
            "Your local branch and its commits are still safe on this computer. Nothing on the remote was overwritten unless Git reported success.`n`nFix the problem above and run Publish-Branch again."
        )
    }

    $combined = $result.CombinedText
    $urls = @([regex]::Matches($combined, 'https?://[^\s''"<>]+/pull/[^\s''"<>]+') |
        ForEach-Object { $_.Value.TrimEnd('.', ',', ')', ']') } |
        Select-Object -Unique)
    if ($urls.Count -gt 0) {
        Open-RepeatersPullRequestPage -Url $urls[-1]
        return
    }

    $remoteResult = Invoke-RepeatersGitChecked -Action "read the URL of remote '$Remote'" -Arguments @('remote', 'get-url', $Remote)
    $remoteLine = $remoteResult.Lines | Select-Object -First 1
    $remoteUrl = if ($null -eq $remoteLine) { '' } else { $remoteLine.Trim() }
    $repoUrl = $null
    if ($remoteUrl -match '^(?i)(?:https?://github\.com/|git@github\.com:|ssh://git@github\.com/)([^/\s]+)/([^/\s]+?)/?$') {
        $repoOwner = $Matches[1]
        $repoName = $Matches[2] -replace '\.git$', ''
        $repoUrl = "https://github.com/$repoOwner/$repoName"
    }

    if ($null -ne $repoUrl) {
        $defaultPath = ([Uri]::EscapeDataString($DefaultBranch)) -replace '%2[Ff]', '/'
        $branchPath = ([Uri]::EscapeDataString($Branch)) -replace '%2[Ff]', '/'
        $compareUrl = "$repoUrl/compare/${defaultPath}...${branchPath}?expand=1"
        Open-RepeatersPullRequestPage -Url $compareUrl
    }
    else {
        Write-RepeatersPanel -Title 'Pull request page not detected' -Message (
            "Git pushed branch '$Branch', but the helper could not derive a GitHub pull request URL for remote '$Remote'.`n`nOpen GitHub in your browser and create the pull request from branch '$Branch'."
        ) -Kind Warning
    }
}

function New-Branch {
    [CmdletBinding()]
    <#
.SYNOPSIS
    Creates a feature branch from updated main.
#>
    param(
        [Parameter(Position = 0)]
        [string] $Topic,
        [string] $Owner,
        [string] $Remote = 'origin'
    )

    $interactive = Test-RepeatersInteractive
    Write-RepeatersBanner -Title 'New branch wizard' -Subtitle "Repository: $($script:RepeatersRepositoryRoot)"
    Initialize-RepeatersBranchTooling
    $ownerInfo = Get-RepeatersOwnerInfo -Owner $Owner
    $ownerName = $ownerInfo.Name
    if ($ownerInfo.Skipped.Count -gt 0) {
        Write-RepeatersPanel -Title 'Some owner settings were ignored' -Message (
            "These Git settings could not be used in a branch name:`n  " + (($ownerInfo.Skipped | ForEach-Object { $_ }) -join "`n  ")
        ) -Kind Warning
    }
    GenXdev\Write-SpectreMarkupLine -Message "Branch owner: [bold]$(ConvertTo-RepeatersMarkup $ownerName)[/] [grey](from $(ConvertTo-RepeatersMarkup $ownerInfo.Source))[/]"
    GenXdev\Write-SpectreLine

    Assert-RepeatersNoGitOperation
    $defaultBranch = Get-RepeatersDefaultBranch -Remote $Remote
    $remoteDefaultSha = Get-RepeatersRemoteBranchSha -Remote $Remote -Branch $defaultBranch
    if ($null -eq $remoteDefaultSha) {
        Stop-RepeatersWizardError -Title 'Default branch not found on remote' -Message "Remote '$Remote' does not have a branch named '$defaultBranch'.`n`nCheck that remote '$Remote' is correct, or pass -Remote <name>. Nothing was changed." -Code 'Default branch missing on remote.'
    }
    $localDefaultSha = Get-RepeatersLocalBranchSha -Branch $defaultBranch
    if ($null -eq $localDefaultSha) {
        Stop-RepeatersWizardError -Title 'Local default branch missing' -Message "This checkout has no local branch named '$defaultBranch'.`n`nThe helper needs that branch to create a new branch from the latest main. Ask a maintainer for help if this is unexpected. Nothing was changed." -Code 'Local default branch missing.'
    }
    Ensure-RepeatersRemoteCommitObject -Remote $Remote -Branch $defaultBranch -Sha $remoteDefaultSha
    $defaultComparison = Get-RepeatersBranchComparison -LocalSha $localDefaultSha -RemoteSha $remoteDefaultSha
    if ($defaultComparison -in @('Ahead', 'Diverged')) {
        Stop-RepeatersWizardError -Title 'Local default branch cannot be updated safely' -Message (
            "Your local '$defaultBranch' branch has commits that are not on '$Remote/$defaultBranch', or the histories differ.`n`n" +
            "The wizard refuses to switch or overwrite anything because Git cannot fast-forward '$defaultBranch'.`n`n" +
            "This often happens when a commit was made directly on main. Follow the recovery steps in docs/git-reference-contributers-workflow.md, then run New-Branch again. Nothing was changed."
        ) -Code 'Local default branch has diverged.'
    }

    $currentBranch = Get-RepeatersCurrentBranch
    $state = Get-RepeatersWorkingTreeState
    $initialSignature = Get-RepeatersWorkingTreeSignature -State $state
    if ($state.HasUnmerged) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'Unresolved conflicts prevent creating a branch'
        Stop-RepeatersWizardError -Title 'Resolve conflicts first' -Message 'Git found files with unresolved merge conflicts. Resolve and commit them first. Nothing was changed.' -Code 'Unresolved conflicts.'
    }

    $useStash = $false
    if ($state.HasTrackedChanges) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'You have changed files that are not committed yet'
        Write-RepeatersPanel -Title 'Your changes are not committed' -Message (
            "Git sees changes to tracked files in your working folder. Creating a new branch requires a clean working folder so your files are not mixed into the wrong branch.`n`n" +
            "You have two choices:`n" +
            "  - Abort: nothing is changed. Commit or stash your changes yourself, then run New-Branch again.`n" +
            "  - Stash: the wizard saves ALL your changes (including new files) in a safe Git stash, creates the new branch from updated '$defaultBranch', then restores your changes on the new branch. If restoring conflicts, your changes remain safely in the stash."
        ) -Kind Warning
        if (-not $interactive) {
            Stop-RepeatersWizardError -Title 'Interactive choice required' -Message 'Run New-Branch in an interactive PowerShell terminal so it can ask how to handle your uncommitted changes. Nothing was changed.' -Code 'Interactive terminal required.'
        }
        $dirtyChoice = Read-RepeatersSpectreSelection -Title 'How do you want to handle these changes?' -Default 'Abort without changing anything (recommended)' -Choices @(
            'Abort without changing anything (recommended)',
            'Stash all changes, create the branch, then restore them on the new branch'
        )
        if ($dirtyChoice -like 'Abort*') {
            Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed. Commit or stash your changes, then run New-Branch again.' -Kind Info
            return
        }
        $useStash = $true
    }
    elseif ($state.HasUntracked) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'You have new files that Git does not track yet'
        Write-RepeatersPanel -Title 'New files are not tracked by Git' -Message (
            "Git sees new files in your folder that have not been added to the repository. Switching branches does not delete them, but Git will refuse to overwrite a file if the new branch needs the same name.`n`n" +
            "Choose Continue to keep these files in your folder as untracked files, or Abort to commit or remove them first."
        ) -Kind Info
        if (-not $interactive) {
            Stop-RepeatersWizardError -Title 'Interactive choice required' -Message 'Run New-Branch in an interactive PowerShell terminal so it can ask what to do with your new files. Nothing was changed.' -Code 'Interactive terminal required.'
        }
        $untrackedChoice = Read-RepeatersSpectreSelection -Title 'What do you want to do with the new files?' -Default 'Abort without changing anything (recommended)' -Choices @(
            'Abort without changing anything (recommended)',
            'Continue and keep the new files untracked'
        )
        if ($untrackedChoice -like 'Abort*') {
            Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed. Commit, move, or remove the new files, then run New-Branch again.' -Kind Info
            return
        }
    }

    if ([string]::IsNullOrWhiteSpace($currentBranch)) {
        $detachedChoiceDefault = 'Abort without changing anything (recommended)'
        Write-RepeatersPanel -Title 'You are not on a branch (detached HEAD)' -Message (
            "Git reports that you are not currently on a named branch. Any commits you made here may not belong to a branch.`n`n" +
            "Recommended: Abort and switch to a branch first. Continue will create the new branch from '$defaultBranch' values only."
        ) -Kind Warning
        if (-not $interactive) {
            Stop-RepeatersWizardError -Title 'Interactive choice required' -Message 'Run New-Branch in an interactive PowerShell terminal. Nothing was changed.' -Code 'Interactive terminal required.'
        }
        $detachedChoice = Read-RepeatersSpectreSelection -Title 'What do you want to do?' -Default $detachedChoiceDefault -Choices @(
            'Abort without changing anything (recommended)',
            "Continue and create the new branch from $defaultBranch"
        )
        if ($detachedChoice -like 'Abort*') {
            Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed.' -Kind Info
            return
        }
    }
    elseif ($currentBranch -ne $defaultBranch) {
        $aheadCount = Get-RepeatersCommitCount -Range "$defaultBranch..$currentBranch"
        if ($aheadCount -gt 0) {
            Write-RepeatersCommitList -Range "$defaultBranch..$currentBranch" -Title "Commits on your current branch '$currentBranch'"
            Write-RepeatersPanel -Title 'You are currently on another branch' -Message (
                "You are on branch '$currentBranch', which has $aheadCount commit(s) that are not in '$defaultBranch'.`n`n" +
                "Creating a new branch from '$defaultBranch' will leave '$currentBranch' exactly as it is. Those commits are NOT moved to the new branch and are NOT lost; you can switch back to '$currentBranch' later.`n`n" +
                "If you meant to continue working on '$currentBranch', choose Abort."
            ) -Kind Warning
            if (-not $interactive) {
                Stop-RepeatersWizardError -Title 'Interactive confirmation required' -Message "Run New-Branch interactively, or switch to '$defaultBranch' first. Nothing was changed." -Code 'Interactive confirmation required.'
            }
            $branchChoice = Read-RepeatersSpectreSelection -Title 'Create a new branch from the default branch anyway?' -Default 'Abort without changing anything (recommended)' -Choices @(
                'Abort without changing anything (recommended)',
                "Continue and create the new branch from $defaultBranch"
            )
            if ($branchChoice -like 'Abort*') {
                Write-RepeatersPanel -Title 'Aborted' -Message "Nothing was changed. You are still on '$currentBranch'." -Kind Info
                return
            }
        }
    }

    while ($true) {
        if ([string]::IsNullOrWhiteSpace($Topic)) {
            if (-not $interactive) {
                Stop-RepeatersWizardError -Title 'Topic required' -Message 'Pass a branch topic, for example: New-Branch map-overlay. Nothing was changed.' -Code 'Topic required.'
            }
            Write-RepeatersPanel -Title 'Choose a branch topic' -Message (
                "Enter a short topic for your work, for example: map-overlay`n`nThe branch name will become: $ownerName/<your-topic>`nLeave the answer empty and press Enter to abort.`n`nAllowed characters: letters, digits, dots, underscores, hyphens (must start with a letter or digit)."
            ) -Kind Info
            $Topic = Read-RepeatersSpectreText -Title '[yellow]Branch topic[/]' -AllowEmpty
            if ([string]::IsNullOrWhiteSpace($Topic)) {
                Write-RepeatersPanel -Title 'Aborted' -Message 'No topic was entered. Nothing was changed.' -Kind Info
                return
            }
        }

        try {
            $topicName = ConvertTo-RepeatersGitBranchSegment -Value $Topic -Name 'topic'
            $branch = "$ownerName/$topicName"
        }
        catch {
            if ($interactive) {
                Write-RepeatersPanel -Title 'Topic not valid' -Message $_.Exception.Message -Kind Warning
                $Topic = ''
                continue
            }
            Stop-RepeatersWizardError -Title 'Topic not valid' -Message $_.Exception.Message -Code 'Invalid branch topic.'
        }

        if (-not (Test-RepeatersGitBranchNameFormat -Branch $branch)) {
            $message = "Git does not allow the branch name '$branch'. Avoid consecutive dots (..), names ending with a dot or '.lock', and other characters Git reserves in branch names."
            if ($interactive) {
                Write-RepeatersPanel -Title 'Branch name not allowed by Git' -Message $message -Kind Warning
                $retry = Read-RepeatersSpectreSelection -Title 'What do you want to do?' -Default 'Abort without changing anything (recommended)' -Choices @(
                    'Abort without changing anything (recommended)',
                    'Enter a different topic'
                )
                if ($retry -like 'Abort*') {
                    Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed.' -Kind Info
                    return
                }
                $Topic = ''
                continue
            }
            Stop-RepeatersWizardError -Title 'Branch name not allowed' -Message "$message`n`nNothing was changed." -Code 'Invalid branch name.'
        }

        $localExists = $null -ne (Get-RepeatersLocalBranchSha -Branch $branch)
        $remoteExists = $null -ne (Get-RepeatersRemoteBranchSha -Remote $Remote -Branch $branch)
        if ($localExists -or $remoteExists) {
            $where = @()
            if ($localExists) { $where += 'on this computer' }
            if ($remoteExists) { $where += "on remote '$Remote'" }
            Write-RepeatersPanel -Title 'Branch name already exists' -Message (
                "Branch '$branch' already exists $(($where -join ' and ')).`n`nChoose a different topic, or clean up the old branch first if it was already merged.`n`nNothing was changed."
            ) -Kind Warning
            if ($interactive) {
                $retry = Read-RepeatersSpectreSelection -Title 'What do you want to do?' -Default 'Abort without changing anything (recommended)' -Choices @(
                    'Abort without changing anything (recommended)',
                    'Enter a different topic'
                )
                if ($retry -like 'Abort*') {
                    Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed.' -Kind Info
                    return
                }
                $Topic = ''
                continue
            }
            Stop-RepeatersWizardError -Title 'Branch already exists' -Message "Branch '$branch' already exists. Choose a different topic. Nothing was changed." -Code 'Branch already exists.'
        }
        break
    }

    $planLines = [System.Collections.Generic.List[string]]::new()
    $planLines.Add("Repository:  $($script:RepeatersRepositoryRoot)")
    $planLines.Add("Owner:       $ownerName (from $($ownerInfo.Source))")
    $planLines.Add("New branch:  $branch")
    $planLines.Add("Base branch: $defaultBranch (updated from $Remote)")
    $planLines.Add("Current:     $(if ([string]::IsNullOrWhiteSpace($currentBranch)) { 'detached HEAD' } else { $currentBranch })")
    if ($useStash) { $planLines.Add('Your uncommitted changes will be stashed and restored on the new branch.') }
    Write-RepeatersPanel -Title 'Plan' -Message ($planLines -join "`n") -Kind Info

    if ($interactive) {
        if (-not (Confirm-RepeatersAction -Title "Create branch '$branch' now?" -Default $true)) {
            Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed.' -Kind Info
            return
        }
    }

    $originalHeadSha = Get-RepeatersHeadSha
    $originalBranch = $currentBranch
    $null = Assert-RepeatersWorkingTreeUnchanged -State $state -ExpectedSignature $initialSignature -Action 'create the branch'
    $stashOid = $null
    if ($useStash) {
        Write-RepeatersSection 'Saving your changes in a safe Git stash'
        $stashMessage = "repeaters-new-branch-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
        $stashResult = Invoke-RepeatersGit -Arguments @('stash', 'push', '--include-untracked', '--message', $stashMessage) -AllowFailure
        if ($stashResult.ExitCode -ne 0) {
            Stop-RepeatersGitError -Action 'save your changes in a Git stash' -Arguments @('stash', 'push', '--include-untracked', '--message', $stashMessage) -Result $stashResult -Additional 'Nothing was changed. Your files are still in your working folder.'
        }
        $stashOidResult = Invoke-RepeatersGit -Arguments @('rev-parse', '--verify', 'refs/stash') -AllowFailure
        if ($stashOidResult.ExitCode -ne 0 -or $stashOidResult.Lines.Count -eq 0) {
            Stop-RepeatersWizardError -Title 'Stash was not created' -Message 'Git did not report a stash after saving your changes. Run git status to inspect your files. No branch was created.' -Code 'Stash was not created.'
        }
        $stashOid = $stashOidResult.Lines[0].Trim()
    }

    $failure = $null
    $created = $false
    Write-RepeatersSection "Switching to '$defaultBranch' and updating it"
    $switchDefaultResult = Invoke-RepeatersGit -Arguments @('switch', $defaultBranch) -AllowFailure
    if ($switchDefaultResult.ExitCode -ne 0) {
        $failure = @{ Action = "switch to branch '$defaultBranch'"; Arguments = @('switch', $defaultBranch); Result = $switchDefaultResult }
    }
    else {
        Write-RepeatersSection "Updating '$defaultBranch' from '$Remote'"
        $pullArguments = @('pull', '--ff-only', $Remote, $defaultBranch)
        $pullResult = Invoke-RepeatersGit -Arguments $pullArguments -AllowFailure
        if ($pullResult.ExitCode -ne 0) {
            $failure = @{ Action = "update branch '$defaultBranch' from remote '$Remote'"; Arguments = $pullArguments; Result = $pullResult }
        }
        else {
            Write-RepeatersSection "Creating branch '$branch'"
            $createArguments = @('switch', '-c', $branch)
            $createResult = Invoke-RepeatersGit -Arguments $createArguments -AllowFailure
            if ($createResult.ExitCode -ne 0) {
                $failure = @{ Action = "create branch '$branch'"; Arguments = $createArguments; Result = $createResult }
            }
            else {
                $created = $true
            }
        }
    }

    if ($null -ne $failure) {
        $positionRestored = $false
        if (-not [string]::IsNullOrWhiteSpace($originalBranch)) {
            $restorePosition = Invoke-RepeatersGit -Arguments @('switch', $originalBranch) -AllowFailure
            $positionRestored = $restorePosition.ExitCode -eq 0
        }
        elseif (-not [string]::IsNullOrWhiteSpace($originalHeadSha)) {
            $restorePosition = Invoke-RepeatersGit -Arguments @('switch', '--detach', $originalHeadSha) -AllowFailure
            $positionRestored = $restorePosition.ExitCode -eq 0
        }
        if ($null -ne $stashOid) {
            if ($positionRestored) {
                $null = Restore-RepeatersStashedChanges -StashOid $stashOid -TargetDescription "your original branch/commit"
            }
            else {
                Write-RepeatersPanel -Title 'Your changes are still safely stashed' -Message "Git could not return to your original branch, so your changes were left in the Git stash (commit $stashOid). Run 'git stash list' and 'git stash pop' when ready." -Kind Warning
            }
        }
        Stop-RepeatersGitError -Action $failure.Action -Arguments $failure.Arguments -Result $failure.Result -Additional 'No new branch was created.'
    }

    if ($null -ne $stashOid) {
        $null = Restore-RepeatersStashedChanges -StashOid $stashOid -TargetDescription "new branch '$branch'"
    }

    Write-RepeatersPanel -Title 'Branch created' -Message (
        "Created branch '$branch' from updated '$defaultBranch'.`n`nNext steps:`n  1. Make your changes in your editor.`n  2. Run Publish-Branch to build, commit, and push your work.`n  3. Open the pull request page and merge it on GitHub.`n  4. Run Cleanup-Branch $topicName after the pull request is merged."
    ) -Kind Success
}

function Publish-Branch {
    [CmdletBinding()]
    <#
.SYNOPSIS
    Builds, commits staged changes, pushes the current branch, and opens a PR page.
#>
    param(
        [switch] $ForceWithLease,
        [string] $Message,
        [string] $Owner,
        [string] $Remote = 'origin'
    )

    $interactive = Test-RepeatersInteractive
    Write-RepeatersBanner -Title 'Publish branch wizard' -Subtitle "Repository: $($script:RepeatersRepositoryRoot)"
    Initialize-RepeatersBranchTooling
    $ownerInfo = Get-RepeatersOwnerInfo -Owner $Owner
    $ownerName = $ownerInfo.Name
    if ($ownerInfo.Skipped.Count -gt 0) {
        Write-RepeatersPanel -Title 'Some owner settings were ignored' -Message (
            "These Git settings could not be used in a branch name:`n  " + (($ownerInfo.Skipped | ForEach-Object { $_ }) -join "`n  ")
        ) -Kind Warning
    }
    GenXdev\Write-SpectreMarkupLine -Message "Branch owner: [bold]$(ConvertTo-RepeatersMarkup $ownerName)[/] [grey](from $(ConvertTo-RepeatersMarkup $ownerInfo.Source))[/]"
    GenXdev\Write-SpectreLine

    Assert-RepeatersNoGitOperation
    $branch = Get-RepeatersCurrentBranch
    if ([string]::IsNullOrWhiteSpace($branch)) {
        Stop-RepeatersWizardError -Title 'You are not on a named branch' -Message "Git reports a detached HEAD (not on a branch).`n`nSwitch to your $ownerName/<topic> branch first, for example: git switch $ownerName/<topic>`n`nNothing was built, staged, committed, or pushed." -Code 'Detached HEAD.'
    }
    $defaultBranch = Get-RepeatersDefaultBranch -Remote $Remote
    if ($branch -eq $defaultBranch -or $branch -notlike "$ownerName/*") {
        Stop-RepeatersWizardError -Title 'Current branch cannot be published by this helper' -Message (
            "You are on branch '$branch', but this helper only publishes branches named '$ownerName/<topic>'.`n`n" +
            "Detected owner: '$ownerName' (from $($ownerInfo.Source)).`n`n" +
            "What to do:`n  - If this is new work, run New-Branch <topic> to create a proper branch, then make your changes there.`n" +
            "  - If your GitHub username is different, pass -Owner <your-github-username> or run: git config --global github.user <your-github-username>`n`n" +
            "Nothing was built, staged, committed, or pushed."
        ) -Code 'Branch name is not publishable.'
    }
    $localDefaultSha = Get-RepeatersLocalBranchSha -Branch $defaultBranch
    if ($null -eq $localDefaultSha) {
        Stop-RepeatersWizardError -Title 'Local default branch missing' -Message "This checkout has no local branch named '$defaultBranch', so the helper cannot compare your branch with it. Nothing was built, staged, committed, or pushed." -Code 'Local default branch missing.'
    }

    $headSha = Get-RepeatersHeadSha
    if ([string]::IsNullOrWhiteSpace($headSha)) {
        Stop-RepeatersWizardError -Title 'No commits on this branch yet' -Message "Git has no commit on the current branch yet. Make a change in your editor first, then run Publish-Branch again. Nothing was built, staged, committed, or pushed." -Code 'No commits yet.'
    }

    $remoteDefaultSha = Get-RepeatersRemoteBranchSha -Remote $Remote -Branch $defaultBranch
    if ([string]::IsNullOrWhiteSpace($remoteDefaultSha)) {
        Stop-RepeatersWizardError -Title 'Default branch missing on remote' -Message "Remote '$Remote' does not have a branch named '$defaultBranch', so the helper cannot check whether your branch conflicts with it. Nothing was built, staged, committed, or pushed." -Code 'Default branch missing on remote.'
    }
    Ensure-RepeatersRemoteCommitObject -Remote $Remote -Branch $defaultBranch -Sha $remoteDefaultSha

    $remoteSha = Get-RepeatersRemoteBranchSha -Remote $Remote -Branch $branch
    Ensure-RepeatersRemoteCommitObject -Remote $Remote -Branch $branch -Sha $remoteSha
    $comparison = Get-RepeatersBranchComparison -LocalSha $headSha -RemoteSha $remoteSha
    $forceApproved = $false
    $forceNeeded = $false

    if ($comparison -eq 'Unknown') {
        Stop-RepeatersWizardError -Title 'Remote branch cannot be inspected' -Message "Remote branch '$Remote/$branch' has a different commit that Git could not load locally. Check your connection and run git fetch $Remote first. Nothing was built, staged, committed, or pushed." -Code 'Remote branch cannot be inspected.'
    }
    if ($comparison -eq 'Behind') {
        $remoteCommits = @(Get-RepeatersCommitLines -Range "$headSha..$remoteSha" -MaxCount 5)
        Write-RepeatersPanel -Title 'Your local branch is behind the remote' -Message (
            "The remote branch '$Remote/$branch' has commits that your local branch does not have:`n`n  $($remoteCommits -join "`n  ")`n`n" +
            "Pushing now would be rejected by Git. Update your branch first (for example, pull or rebase onto '$Remote/$branch'), then run Publish-Branch again.`n`nNothing was built, staged, committed, or pushed."
        ) -Kind Warning
        Stop-RepeatersWizardError -Title 'Branch is behind remote' -Message 'Update your branch from the remote before publishing. Nothing was built, staged, committed, or pushed.' -Code 'Branch is behind remote.'
    }
    if ($comparison -eq 'Diverged') {
        if (-not $ForceWithLease) {
            $remoteCommits = @(Get-RepeatersCommitLines -Range "$headSha..$remoteSha" -MaxCount 5)
            Write-RepeatersPanel -Title 'Your branch and remote branch have different commits' -Message (
                "The remote branch '$Remote/$branch' has commits that your local branch does not have:`n`n  $($remoteCommits -join "`n  ")`n`n" +
                "This usually happens after you rebased or amended your branch. If that was intentional, rerun with -ForceWithLease.`n`n" +
                "Nothing was built, staged, committed, or pushed."
            ) -Kind Warning
            Stop-RepeatersWizardError -Title 'Branch histories differ' -Message 'Your branch and remote branch differ. Rerun with -ForceWithLease only if you intentionally rewrote your own branch. Nothing was built, staged, committed, or pushed.' -Code 'Branch histories differ.'
        }
        $remoteCommits = @(Get-RepeatersCommitLines -Range "$headSha..$remoteSha" -MaxCount 5)
        Write-RepeatersPanel -Title 'Force push requested on rewritten branch' -Message (
            "You passed -ForceWithLease, and your branch history differs from remote branch '$Remote/$branch'.`n`n" +
            "Commits currently on the remote that are not in your local branch:`n  $($remoteCommits -join "`n  ")`n`n" +
            "Continuing will replace the remote branch with your local branch. -ForceWithLease protects you if the remote changes again before the push."
        ) -Kind Warning
        if ($interactive) {
            if (-not (Confirm-RepeatersAction -Title 'Replace the remote branch with your local branch?' -Default $false)) {
                Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was built, staged, committed, or pushed.' -Kind Info
                return
            }
            $forceApproved = $true
            $forceNeeded = $true
        }
        else {
            Stop-RepeatersWizardError -Title 'Interactive confirmation required' -Message 'Run Publish-Branch in an interactive terminal to confirm replacing the remote branch. Nothing was built, staged, committed, or pushed.' -Code 'Interactive confirmation required.'
        }
    }
    elseif ($ForceWithLease -and $null -ne $remoteSha) {
        $forceNeeded = $true
        $forceApproved = $true
    }

    $alreadyMergedCommits = @(Get-RepeatersAlreadyMergedCommits -UpstreamSha $remoteDefaultSha -HeadSha $headSha)
    if ($alreadyMergedCommits.Count -gt 0) {
        Write-RepeatersPanel -Title 'Branch contains commits already merged into default' -Message (
            "These commits on '$branch' are already part of '$Remote/$defaultBranch' under a different commit ID (usually because a pull request was merged with 'Squash and merge'):`n`n" +
            "  $($alreadyMergedCommits -join "`n  ")`n`n" +
            "Adding more commits to a branch after its pull request was merged causes merge conflicts later.`n`n" +
            "Recommended: merge this pull request, run Cleanup-Branch, and start the next change on a fresh branch with New-Branch."
        ) -Kind Warning
    }

    $mergePreview = Get-RepeatersMergePreview -BaseSha $remoteDefaultSha -HeadSha $headSha
    if (-not $mergePreview.Supported) {
        Write-RepeatersPanel -Title 'Conflict check skipped' -Message (
            "This Git version does not support 'git merge-tree --write-tree', so the helper cannot check whether '$branch' conflicts with '$Remote/$defaultBranch' before pushing. GitHub may still report conflicts on the pull request."
        ) -Kind Warning
    }
    elseif ($mergePreview.HasConflicts) {
        $conflictPaths = @($mergePreview.ConflictPaths)
        Write-RepeatersPanel -Title "Branch conflicts with '$Remote/$defaultBranch'" -Message (
            "Merging '$branch' into '$Remote/$defaultBranch' would conflict in these files:`n`n" +
            "  $($conflictPaths -join "`n  ")`n`n" +
            "GitHub would report these conflicts on the pull request only after you publish. This usually happens when '$Remote/$defaultBranch' moved on after you created the branch, or when you kept adding commits to a branch whose pull request was already squash-merged.`n`n" +
            "You can merge '$Remote/$defaultBranch' into '$branch' now and resolve the conflicts locally in VS Code before publishing."
        ) -Kind Warning

        $preMergeState = Get-RepeatersWorkingTreeState
        if (-not $preMergeState.IsClean) {
            Write-RepeatersPanel -Title 'Uncommitted changes prevent the local merge' -Message (
                "Your working folder has uncommitted changes. Commit or stash them first, then run Publish-Branch again and choose to merge '$Remote/$defaultBranch' locally."
            ) -Kind Warning
        }
        elseif ($interactive) {
            if (Confirm-RepeatersAction -Title "Merge '$Remote/$defaultBranch' into '$branch' now so you can resolve the conflicts locally?" -Default $true) {
                $preMergeSignature = Get-RepeatersWorkingTreeSignature -State $preMergeState
                $null = Assert-RepeatersWorkingTreeUnchanged -State $preMergeState -ExpectedSignature $preMergeSignature -Action 'merge the default branch into your branch'
                Write-RepeatersSection "Merging '$Remote/$defaultBranch' into '$branch'"
                $mergeArguments = @('merge', '-m', "Merge '$Remote/$defaultBranch' into '$branch'", $remoteDefaultSha)
                $mergeResult = Invoke-RepeatersGit -Arguments $mergeArguments -AllowFailure
                if ($mergeResult.ExitCode -eq 0) {
                    Write-RepeatersPanel -Title 'Merge completed without conflicts' -Message (
                        "'$Remote/$defaultBranch' was merged into '$branch' and no conflicts were found.`n`nRun Publish-Branch again to build, commit, and push your branch."
                    ) -Kind Success
                    return
                }
                $postMergeState = Get-RepeatersWorkingTreeState
                if ($postMergeState.HasUnmerged) {
                    $unmergedFiles = @($postMergeState.UnmergedEntries | ForEach-Object { $_.Path })
                    Write-RepeatersPanel -Title 'Conflicts are ready to resolve in VS Code' -Message (
                        "Git stopped the merge with conflicts in these files:`n`n" +
                        "  $($unmergedFiles -join "`n  ")`n`n" +
                        "Next steps:`n" +
                        "  1. Open each file in VS Code and keep the correct code (VS Code marks both sides of each conflict).`n" +
                        "  2. Save the resolved files and stage them (Source Control shows them as merge conflicts).`n" +
                        "  3. Commit the merge (Source Control: Commit, or run: git commit --no-edit).`n" +
                        "  4. Run Publish-Branch again.`n`n" +
                        "To cancel the merge instead, run: git merge --abort`n`n" +
                        "The helper did not build, commit, or push anything. The merge is in progress in your working folder."
                    ) -Kind Warning
                    return
                }
                Stop-RepeatersGitError -Action "merge '$Remote/$defaultBranch' into '$branch'" -Arguments $mergeArguments -Result $mergeResult -Additional 'Nothing was built, committed, or pushed.'
            }
        }

        Stop-RepeatersWizardError -Title 'Resolve branch conflicts before publishing' -Message (
            "Branch '$branch' conflicts with '$Remote/$defaultBranch'. Resolve the conflicts locally first.`n`n" +
            "What to do:`n" +
            "  1. Run: git fetch $Remote`n" +
            "  2. Run: git merge $Remote/$defaultBranch`n" +
            "  3. Resolve the conflicted files in VS Code, stage them, and commit the merge.`n" +
            "  4. Run Publish-Branch again.`n`n" +
            "Nothing was built, staged, committed, or pushed."
        ) -Code 'Branch conflicts with default branch.'
    }

    Write-RepeatersSection 'Step 1: Building the project'
    Write-RepeatersPanel -Title 'Build check' -Message (
        "The helper runs make.cmd first. If the build fails, nothing is staged, committed, or pushed.`nThe build tool may clear the screen; that is normal."
    ) -Kind Info
    $makeCmd = Join-Path $script:RepeatersRepositoryRoot 'make.cmd'
    if (-not (Test-Path -LiteralPath $makeCmd -PathType Leaf)) {
        Stop-RepeatersWizardError -Title 'Build entry point missing' -Message "Missing build entry point: $makeCmd`n`nNothing was staged, committed, or pushed." -Code 'Missing make.cmd.'
    }
    Push-Location -LiteralPath $script:RepeatersRepositoryRoot
    try {
        & $makeCmd
        $buildExitCode = $LASTEXITCODE
    }
    finally {
        Pop-Location
    }
    if ($buildExitCode -ne 0) {
        Write-RepeatersPanel -Title 'Build failed' -Message (
            "make.cmd failed with exit code $buildExitCode.`n`nNothing was staged, committed, or pushed. Fix the build errors shown above, then run Publish-Branch again."
        ) -Kind Error
        throw "Build failed with exit code $buildExitCode."
    }
    Write-RepeatersPanel -Title 'Build passed' -Message 'The project built successfully.' -Kind Success

    $state = Get-RepeatersWorkingTreeState
    $stateSignature = Get-RepeatersWorkingTreeSignature -State $state
    if ($state.HasUnmerged) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'Unresolved conflicts prevent publishing'
        Stop-RepeatersWizardError -Title 'Resolve conflicts first' -Message 'Git found files with unresolved merge conflicts. Resolve and commit them yourself first. Nothing was staged, committed, or pushed.' -Code 'Unresolved conflicts.'
    }

    if ([string]::IsNullOrWhiteSpace($remoteSha)) {
        $commitCount = Get-RepeatersCommitCount -Range "$defaultBranch..HEAD"
        $unpushedRange = "$defaultBranch..HEAD"
        $hasUnpushed = $commitCount -gt 0
    }
    elseif ($comparison -eq 'Ahead' -or $comparison -eq 'Diverged') {
        $commitCount = Get-RepeatersCommitCount -Range "$remoteSha..HEAD"
        $unpushedRange = "$remoteSha..HEAD"
        $hasUnpushed = $commitCount -gt 0
    }
    else {
        $commitCount = 0
        $unpushedRange = $null
        $hasUnpushed = $false
    }

    if (-not $state.HasAnyChanges) {
        if (-not $hasUnpushed) {
            Write-RepeatersPanel -Title 'Nothing to publish' -Message (
                "There are no uncommitted changes and no new commits to push.`nYour branch '$branch' already matches the remote branch (or has no new commits yet).`n`nMake a change, then run Publish-Branch again."
            ) -Kind Info
            return
        }

        Write-RepeatersCommitList -Range $unpushedRange -Title "Commits that will be pushed from '$branch'"
        Write-RepeatersPanel -Title 'Ready to push existing commits' -Message (
            "All changes are already committed. The helper will push branch '$branch' to '$Remote'.`nNo files will be staged or changed."
        ) -Kind Info
        if ($interactive) {
            if (-not (Confirm-RepeatersAction -Title "Push these commits to '$Remote/$branch' now?" -Default $true)) {
                Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was pushed.' -Kind Info
                return
            }
        }
        Invoke-RepeatersBranchPush -Branch $branch -Remote $Remote -DefaultBranch $defaultBranch -UseForceWithLease $forceNeeded -ExpectedRemoteSha $remoteSha
        Write-RepeatersPanel -Title 'Publish complete' -Message "Branch '$branch' was pushed to '$Remote'." -Kind Success
        return
    }

    Write-RepeatersWorkingTreeReport -State $state -Title 'Changes found after the build'
    if (-not $interactive) {
        Stop-RepeatersWizardError -Title 'Interactive choices required' -Message 'Run Publish-Branch in an interactive PowerShell terminal so it can ask how to commit your changes. Nothing was staged, committed, or pushed.' -Code 'Interactive terminal required.'
    }

    $canCommitOnlyStaged = $state.HasStaged
    if ($state.HasPartialStaging) {
        Write-RepeatersPanel -Title 'Some files are partly staged' -Message (
            "Git reports files that have some changes staged for the next commit and some changes not staged.`n`n" +
            "If you choose to commit all changes, the complete files will be staged and your partial staging selection will be replaced.`n" +
            "To keep your exact staging selection, choose Abort and review in VS Code, or choose to commit only the changes already staged."
        ) -Kind Warning
    }

    $choices = [System.Collections.Generic.List[string]]::new()
    $choices.Add('Commit all changes shown')
    if ($canCommitOnlyStaged) { $choices.Add('Commit only the changes already staged') }
    if ($hasUnpushed) { $choices.Add('Push existing commits only and leave these changes untouched') }
    $choices.Add('Abort without changing anything')
    $defaultChoice = if ($state.HasPartialStaging) { 'Abort without changing anything' } else { 'Commit all changes shown' }
    $action = Read-RepeatersSpectreSelection -Title 'What do you want to do with these changes?' -Choices $choices.ToArray() -Default $defaultChoice

    if ($action -eq 'Abort without changing anything') {
        Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was staged, committed, or pushed. Your files are untouched.' -Kind Info
        return
    }

    if ($action -eq 'Push existing commits only and leave these changes untouched') {
        Write-RepeatersCommitList -Range $unpushedRange -Title "Commits that will be pushed from '$branch'"
        Write-RepeatersPanel -Title 'Existing commits will be pushed' -Message (
            "The helper will push commits that are already committed.`nYour uncommitted files and newly added files will stay exactly as they are.`nNo files will be staged, committed, or changed."
        ) -Kind Info
        if (-not (Confirm-RepeatersAction -Title "Push existing commits to '$Remote/$branch' now?" -Default $true)) {
            Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was pushed and no files were changed.' -Kind Info
            return
        }
        Invoke-RepeatersBranchPush -Branch $branch -Remote $Remote -DefaultBranch $defaultBranch -UseForceWithLease $forceNeeded -ExpectedRemoteSha $remoteSha
        Write-RepeatersPanel -Title 'Publish complete' -Message "Existing commits on branch '$branch' were pushed to '$Remote'. Your uncommitted changes were left untouched." -Kind Success
        return
    }

    $stageAll = $false
    if ($action -eq 'Commit all changes shown') {
        $stageAll = $true
        if ($state.HasPartialStaging) {
            if (-not (Confirm-RepeatersAction -Title 'Replace your partial staging with complete files and continue?' -Default $false)) {
                Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was staged, committed, or pushed. Your staging selection is unchanged.' -Kind Info
                return
            }
        }
    }
    else {
        if (-not $state.HasStaged) {
            Stop-RepeatersWizardError -Title 'No staged changes to commit' -Message 'Git found no staged changes. Nothing was committed or pushed.' -Code 'No staged changes.'
        }
    }

    $null = Assert-RepeatersCommitIdentity

    $commitMessage = Read-RepeatersCommitMessage -ProvidedMessage $Message
    if ($null -eq $commitMessage) {
        Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was staged, committed, or pushed. Your files are untouched.' -Kind Info
        return
    }

    Write-RepeatersPanel -Title 'Commit message' -Message $commitMessage -Kind Info
    if ($stageAll) {
        Write-RepeatersPanel -Title 'Files that will be committed' -Message (
            "All changes listed in the working folder report above will be staged and committed.`nThis includes deletions and new files."
        ) -Kind Info
    }
    else {
        $stagedList = ($state.StagedEntries | ForEach-Object { "  $($_.Status) $($_.Path)" }) -join "`n"
        Write-RepeatersPanel -Title 'Files that will be committed' -Message (
            "Only the changes already staged will be committed:`n$stagedList`n`nOther modified or new files will be left untouched."
        ) -Kind Info
    }
    if ($forceNeeded -and $comparison -eq 'Diverged') {
        Write-RepeatersPanel -Title 'Force push reminder' -Message (
            "This publish will replace remote branch '$Remote/$branch' using -ForceWithLease with the expected remote commit detected earlier: $remoteSha"
        ) -Kind Warning
    }

    $plan = [System.Collections.Generic.List[string]]::new()
    $plan.Add("Branch:  $branch")
    $plan.Add("Remote:  $Remote")
    $plan.Add("Action:  Create a new local commit and push it")
    if ($forceNeeded -and $comparison -eq 'Diverged') { $plan.Add('Remote branch will be replaced with --force-with-lease.') }
    Write-RepeatersPanel -Title 'Plan' -Message ($plan -join "`n") -Kind Info

    if (-not (Confirm-RepeatersAction -Title 'Commit and push now?' -Default $true)) {
        Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was staged, committed, or pushed. Your files are untouched.' -Kind Info
        return
    }

    $null = Assert-RepeatersWorkingTreeUnchanged -State $state -ExpectedSignature $stateSignature -Action 'stage, commit, or push your changes'
    $indexBackup = Backup-RepeatersGitIndex
    $commitFailure = $null
    $nothingToCommit = $false
    try {
        if ($stageAll) {
            Write-RepeatersSection 'Staging your changes'
            $stageArguments = @('add', '-A')
            $stageResult = Invoke-RepeatersGit -Arguments $stageArguments -AllowFailure
            if ($stageResult.ExitCode -ne 0) {
                $commitFailure = @{ Action = 'stage your changes'; Arguments = $stageArguments; Result = $stageResult }
            }
        }

        if ($null -eq $commitFailure) {
            $diffResult = Invoke-RepeatersGit -Arguments @('diff', '--cached', '--quiet') -AllowFailure
            if ($diffResult.ExitCode -eq 0) {
                $nothingToCommit = $true
            }
            elseif ($diffResult.ExitCode -ne 1) {
                $commitFailure = @{ Action = 'check staged changes'; Arguments = @('diff', '--cached', '--quiet'); Result = $diffResult }
            }
        }

        if ($null -eq $commitFailure -and -not $nothingToCommit) {
            Write-RepeatersSection 'Creating the Git commit'
            $commitArguments = @('commit', '-F', '-')
            $commitResult = Invoke-RepeatersGit -Arguments $commitArguments -StandardInput ($commitMessage + "`n") -AllowFailure
            if ($commitResult.ExitCode -ne 0) {
                $commitFailure = @{ Action = 'create the Git commit'; Arguments = $commitArguments; Result = $commitResult }
            }
            else {
                if (-not [string]::IsNullOrWhiteSpace($commitResult.CombinedText)) {
                    foreach ($line in ($commitResult.CombinedText -split "\r?\n")) {
                        Write-RepeatersRawLine -Line $line
                    }
                    GenXdev\Write-SpectreLine
                }
            }
        }
    }
    finally {
        if ($null -ne $commitFailure -or $nothingToCommit) {
            Restore-RepeatersGitIndex -Backup $indexBackup
        }
        Remove-RepeatersGitIndexBackup -Backup $indexBackup
    }

    if ($nothingToCommit) {
        Stop-RepeatersWizardError -Title 'Nothing to commit' -Message 'After staging, Git found no changes to commit. Nothing was committed or pushed, and your staging state was restored.' -Code 'Nothing to commit.'
    }
    if ($null -ne $commitFailure) {
        Stop-RepeatersGitError -Action $commitFailure.Action -Arguments $commitFailure.Arguments -Result $commitFailure.Result -Additional (
            "Your staging state was restored to how it was before Publish-Branch started, and the helper did not overwrite your edited files. Nothing was committed or pushed."
        )
    }

    Write-RepeatersPanel -Title 'Commit created' -Message 'Your commit was created locally. Next the helper will push it.' -Kind Success

    $committedHeadSha = Get-RepeatersHeadSha
    $postCommitPreview = Get-RepeatersMergePreview -BaseSha $remoteDefaultSha -HeadSha $committedHeadSha
    if ($postCommitPreview.Supported -and $postCommitPreview.HasConflicts) {
        $conflictPaths = @($postCommitPreview.ConflictPaths)
        Stop-RepeatersWizardError -Title 'New commit conflicts with the default branch' -Message (
            "Your commit was created locally, but merging '$branch' into '$Remote/$defaultBranch' would conflict in these files:`n`n" +
            "  $($conflictPaths -join "`n  ")`n`n" +
            "The helper did not push the commit.`n`n" +
            "What to do:`n" +
            "  1. Run: git fetch $Remote`n" +
            "  2. Run: git merge $Remote/$defaultBranch`n" +
            "  3. Resolve the conflicted files in VS Code, stage them, and commit the merge.`n" +
            "  4. Run Publish-Branch again to push the existing commits."
        ) -Code 'Branch conflicts with default branch.'
    }

    Invoke-RepeatersBranchPush -Branch $branch -Remote $Remote -DefaultBranch $defaultBranch -UseForceWithLease ($forceNeeded -or $forceApproved) -ExpectedRemoteSha $remoteSha

    $remaining = Get-RepeatersWorkingTreeState
    $doneMessage = "Branch '$branch' was committed and pushed to '$Remote'."
    if ($remaining.HasAnyChanges) {
        if ($stageAll) {
            $doneMessage += "`n`nSome changes remain uncommitted in your working folder (for example, changes made by a Git hook while committing). Review them before publishing again."
        }
        else {
            $doneMessage += "`n`nOther uncommitted changes were left untouched in your working folder."
        }
    }
    Write-RepeatersPanel -Title 'Publish complete' -Message $doneMessage -Kind Success
}

function Cleanup-Branch {
    [CmdletBinding()]
    <#
.SYNOPSIS
    Deletes a merged feature branch locally and on the remote.
#>
    param(
        [Parameter(Position = 0)]
        [string] $Topic,
        [string] $Owner,
        [string] $Remote = 'origin',
        [switch] $Force
    )

    $interactive = Test-RepeatersInteractive
    Write-RepeatersBanner -Title 'Cleanup branch wizard' -Subtitle "Repository: $($script:RepeatersRepositoryRoot)"
    Initialize-RepeatersBranchTooling
    $ownerInfo = Get-RepeatersOwnerInfo -Owner $Owner
    $ownerName = $ownerInfo.Name
    if ($ownerInfo.Skipped.Count -gt 0) {
        Write-RepeatersPanel -Title 'Some owner settings were ignored' -Message (
            "These Git settings could not be used in a branch name:`n  " + (($ownerInfo.Skipped | ForEach-Object { $_ }) -join "`n  ")
        ) -Kind Warning
    }
    GenXdev\Write-SpectreMarkupLine -Message "Branch owner: [bold]$(ConvertTo-RepeatersMarkup $ownerName)[/] [grey](from $(ConvertTo-RepeatersMarkup $ownerInfo.Source))[/]"
    GenXdev\Write-SpectreLine

    Assert-RepeatersNoGitOperation
    $defaultBranch = Get-RepeatersDefaultBranch -Remote $Remote
    $currentBranch = Get-RepeatersCurrentBranch
    $originalBranch = $currentBranch

    if ([string]::IsNullOrWhiteSpace($Topic)) {
        if ([string]::IsNullOrWhiteSpace($currentBranch)) {
            Stop-RepeatersWizardError -Title 'No branch name given' -Message "You are not on a named branch (detached HEAD), so the helper needs a cleanup topic, for example: Cleanup-Branch map-overlay`n`nNothing was changed." -Code 'No branch topic.'
        }
        $branch = $currentBranch
    }
    else {
        $trimmed = $Topic.Trim()
        try {
            if ($trimmed -match '^[^/]+/[^/]+$') {
                $segments = $trimmed.Split('/', 2)
                $branch = (ConvertTo-RepeatersGitBranchSegment -Value $segments[0] -Name 'owner') + '/' +
                    (ConvertTo-RepeatersGitBranchSegment -Value $segments[1] -Name 'topic')
            }
            else {
                $topicName = ConvertTo-RepeatersGitBranchSegment -Value $trimmed -Name 'topic'
                $branch = "$ownerName/$topicName"
            }
        }
        catch {
            Stop-RepeatersWizardError -Title 'Cleanup topic not valid' -Message "$($_.Exception.Message)`n`nNothing was changed." -Code 'Invalid cleanup topic.'
        }
        if (-not (Test-RepeatersGitBranchNameFormat -Branch $branch)) {
            Stop-RepeatersWizardError -Title 'Branch name not allowed by Git' -Message "Git cannot use the branch name '$branch'.`n`nNothing was changed." -Code 'Invalid branch name.'
        }
    }

    if ([string]::IsNullOrWhiteSpace($branch) -or $branch -eq $defaultBranch -or $branch -notlike "$ownerName/*") {
        Stop-RepeatersWizardError -Title 'Branch cannot be cleaned up by this helper' -Message (
            "The target branch is '$branch', but this helper only cleans up branches named '$ownerName/<topic>' and never deletes '$defaultBranch'.`n`n" +
            "Pass a topic such as: Cleanup-Branch map-overlay`nOr pass the full branch name if it starts with '$ownerName/'.`n`nNothing was changed."
        ) -Code 'Branch cannot be cleaned up.'
    }

    $localSha = Get-RepeatersLocalBranchSha -Branch $branch
    $remoteSha = Get-RepeatersRemoteBranchSha -Remote $Remote -Branch $branch
    if ($null -eq $localSha -and $null -eq $remoteSha) {
        Write-RepeatersPanel -Title 'Nothing to clean up' -Message "Branch '$branch' does not exist on this computer or on remote '$Remote'. Nothing was changed." -Kind Info
        return
    }
    Ensure-RepeatersRemoteCommitObject -Remote $Remote -Branch $branch -Sha $remoteSha

    $state = Get-RepeatersWorkingTreeState
    $initialSignature = Get-RepeatersWorkingTreeSignature -State $state
    if ($state.HasUnmerged) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'Unresolved conflicts prevent cleanup'
        Stop-RepeatersWizardError -Title 'Resolve conflicts first' -Message 'Git found files with unresolved merge conflicts. Resolve and commit them yourself first. Nothing was changed.' -Code 'Unresolved conflicts.'
    }
    if ($state.HasTrackedChanges) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'Uncommitted changes prevent cleanup'
        Stop-RepeatersWizardError -Title 'Save or discard your changes first' -Message (
            "Git sees changed files in your working folder. Cleanup switches to '$defaultBranch', and the helper will not risk your modified files.`n`n" +
            "Commit your changes, or save them with: git stash push -u -m `"wip`"`nThen run Cleanup-Branch again.`n`nNothing was changed."
        ) -Code 'Uncommitted changes.'
    }
    if ($state.HasUntracked) {
        Write-RepeatersWorkingTreeReport -State $state -Title 'New files in your working folder'
        Write-RepeatersPanel -Title 'New files will stay in your folder' -Message (
            "Git sees new files that are not tracked yet. Cleanup does not delete them; they stay in your folder and remain untracked. Git will refuse to overwrite them if '$defaultBranch' needs the same file names."
        ) -Kind Info
    }

    $worktreePaths = @(Get-RepeatersWorktreePathsForBranch -Branch $branch)
    $otherWorktrees = @($worktreePaths | Where-Object {
        [System.IO.Path]::GetFullPath($_) -ne [System.IO.Path]::GetFullPath($script:RepeatersRepositoryRoot)
    })
    if ($otherWorktrees.Count -gt 0) {
        Stop-RepeatersWizardError -Title 'Branch is open in another worktree' -Message (
            "Branch '$branch' is checked out in another Git worktree:`n  $($otherWorktrees -join "`n  ")`n`nClose that worktree or switch it to another branch, then try again. Nothing was changed."
        ) -Code 'Branch is checked out in another worktree.'
    }

    $localDefaultSha = Get-RepeatersLocalBranchSha -Branch $defaultBranch
    if ($null -eq $localDefaultSha) {
        Stop-RepeatersWizardError -Title 'Local default branch missing' -Message "This checkout has no local branch named '$defaultBranch'. Cleanup needs it to switch away from the branch before deleting. Nothing was changed." -Code 'Local default branch missing.'
    }
    $remoteDefaultSha = Get-RepeatersRemoteBranchSha -Remote $Remote -Branch $defaultBranch
    if ($null -eq $remoteDefaultSha) {
        Stop-RepeatersWizardError -Title 'Default branch missing on remote' -Message "Remote '$Remote' does not have a branch named '$defaultBranch'. Cleanup cannot safely update '$defaultBranch'. Nothing was changed." -Code 'Default branch missing on remote.'
    }
    Ensure-RepeatersRemoteCommitObject -Remote $Remote -Branch $defaultBranch -Sha $remoteDefaultSha
    $defaultComparison = Get-RepeatersBranchComparison -LocalSha $localDefaultSha -RemoteSha $remoteDefaultSha
    if ($defaultComparison -in @('Ahead', 'Diverged')) {
        Stop-RepeatersWizardError -Title 'Local default branch cannot be updated safely' -Message (
            "Your local '$defaultBranch' branch has commits that are not on '$Remote/$defaultBranch', or the histories differ.`n`n" +
            "Cleanup updates '$defaultBranch' before deleting anything, and it will not overwrite or mix those commits. Follow the recovery steps in docs/git-reference-contributers-workflow.md, then run Cleanup-Branch again.`n`nNothing was changed."
        ) -Code 'Local default branch has diverged.'
    }

    $branchMergeState = 'Merged'
    $branchShaForCheck = if ($null -ne $localSha) { $localSha } else { $remoteSha }
    if ($null -ne $branchShaForCheck) {
        $branchMergeState = Get-RepeatersBranchMergeState -DefaultSha $remoteDefaultSha -BranchSha $branchShaForCheck
    }
    $branchNotConfirmedMerged = ($null -ne $branchShaForCheck) -and ($branchMergeState -notin @('Merged', 'SquashMerged'))
    if ($branchMergeState -eq 'NotMerged') {
        $compareRef = if ($null -ne $localSha) { $branch } else { $remoteSha }
        Write-RepeatersCommitList -Range "$remoteDefaultSha..$compareRef" -Title "Commits on '$branch' that are not in '$Remote/$defaultBranch'"
        Write-RepeatersPanel -Title "Branch changes are not in '$Remote/$defaultBranch' yet" -Message (
            "Merging '$branch' into '$Remote/$defaultBranch' would add changes that are not there yet, or would conflict with it. Its commits are not part of '$Remote/$defaultBranch'.`n`n" +
            "If the pull request is still open or was never merged, deleting the branch removes its commits locally and on '$Remote'. Merge the pull request on GitHub first, then run Cleanup-Branch again."
        ) -Kind Warning
    }
    elseif ($branchMergeState -eq 'SquashMerged') {
        Write-RepeatersPanel -Title 'Branch changes are already in default' -Message (
            "Merging '$branch' into '$Remote/$defaultBranch' would change nothing: all of its changes are already there, for example because the pull request was merged with 'Squash and merge'. It is safe to delete the branch."
        ) -Kind Success
    }
    elseif ($branchMergeState -eq 'Merged') {
        Write-RepeatersPanel -Title 'Branch appears merged' -Message "Branch '$branch' is already part of '$Remote/$defaultBranch' according to Git." -Kind Success
    }
    else {
        Write-RepeatersPanel -Title 'Branch merge state could not be checked' -Message (
            "This Git version does not support 'git merge-tree --write-tree', so the helper cannot confirm whether '$branch' is already part of '$Remote/$defaultBranch'.`n`n" +
            "Before continuing, open GitHub and make sure the pull request for '$branch' really is merged. Deleting an unmerged branch removes its commits locally and on '$Remote'."
        ) -Kind Warning
    }

    $remoteDiffers = ($null -ne $localSha) -and ($null -ne $remoteSha) -and ($localSha -ne $remoteSha)
    $remoteHasExtraCommits = $false
    if ($remoteDiffers) {
        if (Test-RepeatersGitAncestor -Ancestor $localSha -Descendant $remoteSha) {
            $remoteHasExtraCommits = $true
            Write-RepeatersCommitList -Range "$localSha..$remoteSha" -Title "Commits on remote '$Remote/$branch' that are not in your local branch"
            Write-RepeatersPanel -Title 'Remote branch has newer or different commits' -Message (
                "Remote branch '$Remote/$branch' points to a different commit than your local branch.`n`n" +
                "Deleting the remote branch will remove those remote commits. Make sure you do not need them before continuing."
            ) -Kind Warning
        }
        else {
            Write-RepeatersPanel -Title 'Remote branch differs from local branch' -Message (
                "Remote branch '$Remote/$branch' points to a different commit than your local branch.`nLocal commit:  $localSha`nRemote commit: $remoteSha`n`nDeleting both branches removes both versions."
            ) -Kind Warning
        }
    }

    if (-not [string]::IsNullOrWhiteSpace($currentBranch) -and $currentBranch -ne $branch) {
        Write-RepeatersPanel -Title 'You are on a different branch' -Message (
            "You are currently on '$currentBranch'. Cleanup will switch you to '$defaultBranch' and leave '$currentBranch' unchanged."
        ) -Kind Info
    }

    $targets = @()
    if ($null -ne $localSha) { $targets += 'local branch' }
    if ($null -ne $remoteSha) { $targets += "remote branch '$Remote'" }
    $planLines = [System.Collections.Generic.List[string]]::new()
    $planLines.Add("Target branch: $branch")
    $planLines.Add("Will delete:     $($targets -join ' and ')")
    $planLines.Add("Will switch to:  $defaultBranch (updated from $Remote)")
    if ($branchNotConfirmedMerged) { $planLines.Add("WARNING: branch changes are not confirmed to be in '$Remote/$defaultBranch'; confirm the pull request is merged first.") }
    if ($remoteHasExtraCommits) { $planLines.Add('WARNING: remote branch has commits not in your local branch.') }
    if ($state.HasUntracked) { $planLines.Add('New untracked files will stay in your folder.') }
    Write-RepeatersPanel -Title 'Plan' -Message ($planLines -join "`n") -Kind Info

    if (-not $Force) {
        if (-not $interactive) {
            Stop-RepeatersWizardError -Title 'Confirmation required' -Message 'Run Cleanup-Branch in an interactive PowerShell terminal, or pass -Force if you are certain. Nothing was changed.' -Code 'Confirmation required.'
        }
        $confirmTitle = if ($branchNotConfirmedMerged -or $remoteHasExtraCommits) {
            "Delete branch '$branch' anyway? Its changes are not confirmed to be in '$defaultBranch', so they can be lost. Choose Yes only after checking the pull request on GitHub."
        }
        else {
            "Delete branch '$branch' locally and on '$Remote'?"
        }
        if (-not (Confirm-RepeatersAction -Title $confirmTitle -Default $false)) {
            Write-RepeatersPanel -Title 'Aborted' -Message 'Nothing was changed. The branch was not deleted.' -Kind Info
            return
        }
    }
    else {
        Write-RepeatersPanel -Title 'Force mode' -Message '-Force was supplied, so the deletion confirmation was skipped.' -Kind Warning
    }

    $null = Assert-RepeatersWorkingTreeUnchanged -State $state -ExpectedSignature $initialSignature -Action 'delete the branch'
    Write-RepeatersSection "Switching to '$defaultBranch' and updating it"
    $switchResult = Invoke-RepeatersGit -Arguments @('switch', $defaultBranch) -AllowFailure
    if ($switchResult.ExitCode -ne 0) {
        Stop-RepeatersGitError -Action "switch to branch '$defaultBranch'" -Arguments @('switch', $defaultBranch) -Result $switchResult -Additional "No branch was deleted. Your files are untouched."
    }
    $pullArguments = @('pull', '--ff-only', $Remote, $defaultBranch)
    $pullResult = Invoke-RepeatersGit -Arguments $pullArguments -AllowFailure
    if ($pullResult.ExitCode -ne 0) {
        $restored = $false
        if (-not [string]::IsNullOrWhiteSpace($originalBranch) -and $originalBranch -ne $defaultBranch -and $null -ne (Get-RepeatersLocalBranchSha -Branch $originalBranch)) {
            $back = Invoke-RepeatersGit -Arguments @('switch', $originalBranch) -AllowFailure
            $restored = $back.ExitCode -eq 0
        }
        $note = if ($restored) { "No branch was deleted. You were switched back to '$originalBranch'." } else { "No branch was deleted. You are now on '$defaultBranch'." }
        Stop-RepeatersGitError -Action "update branch '$defaultBranch' from remote '$Remote'" -Arguments $pullArguments -Result $pullResult -Additional $note
    }

    if ($null -ne $remoteSha) {
        Write-RepeatersSection "Deleting remote branch '$Remote/$branch'"
        $deleteRemoteArgs = @('push', '--delete', $Remote, $branch)
        if (-not [string]::IsNullOrWhiteSpace($remoteSha)) {
            $deleteRemoteArgs = @('push', '--delete', "--force-with-lease=refs/heads/${branch}:${remoteSha}", $Remote, $branch)
        }
        $deleteRemoteResult = Invoke-RepeatersGit -Arguments $deleteRemoteArgs -AllowFailure
        if ($deleteRemoteResult.ExitCode -ne 0) {
            Stop-RepeatersGitError -Action "delete remote branch '$Remote/$branch'" -Arguments $deleteRemoteArgs -Result $deleteRemoteResult -Additional "The local branch was NOT deleted either. '$defaultBranch' was updated, but the target branch still exists locally and on '$Remote'."
        }
        Write-RepeatersPanel -Title 'Remote branch deleted' -Message "Deleted remote branch '$Remote/$branch'." -Kind Success
    }

    if ($null -ne $localSha) {
        Write-RepeatersSection "Deleting local branch '$branch'"
        $deleteLocalArgs = @('branch', '-D', $branch)
        $deleteLocalResult = Invoke-RepeatersGit -Arguments $deleteLocalArgs -AllowFailure
        if ($deleteLocalResult.ExitCode -ne 0) {
            Stop-RepeatersGitError -Action "delete local branch '$branch'" -Arguments $deleteLocalArgs -Result $deleteLocalResult -Additional "The remote branch was already deleted, but the local branch '$branch' remains on this computer. Run Cleanup-Branch '$Topic' again or delete it manually after fixing the problem."
        }
        Write-RepeatersPanel -Title 'Local branch deleted' -Message "Deleted local branch '$branch'." -Kind Success
    }

    $fetchResult = Invoke-RepeatersGit -Arguments @('fetch', '--prune', $Remote) -AllowFailure
    if ($fetchResult.ExitCode -ne 0) {
        Write-RepeatersPanel -Title 'Cleanup finished with a warning' -Message "The branch was deleted, but 'git fetch --prune $Remote' failed. Remote-tracking information may be stale. Git said:`n$($fetchResult.CombinedText.Trim())" -Kind Warning
    }

    Write-RepeatersPanel -Title 'Cleanup complete' -Message "Branch '$branch' was removed. You are now on updated '$defaultBranch'. Your next change can start with New-Branch." -Kind Success
}

Export-ModuleMember -Function 'build', 'New-Branch', 'Publish-Branch', 'Cleanup-Branch'
