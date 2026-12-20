# Deployment profiles: selection, validation, secret handling, transports,
# runtime repeater configuration, proxy derivation, and the profile UI.

$script:SolutionRoot = Split-Path -Parent $PSScriptRoot
$script:GoogleMapsApiKeyPlaceholder = 'Enter-Your-GoogleMaps-API-Key-Here'
$script:ActiveDraftName = $null
$script:ActiveDraftData = $null

# ---------------------------------------------------------------------------
# Generic helpers
# ---------------------------------------------------------------------------

function Test-DeploymentHasKey {
    param($Table, [string]$Key)

    if ($null -eq $Table -or -not ($Table -is [System.Collections.IDictionary])) { return $false }
    return $Table.Contains($Key)
}

function Get-DeploymentValue {
    param($Table, [string]$Key, $Default = $null)

    if (Test-DeploymentHasKey $Table $Key) {
        $value = $Table[$Key]
        if ($null -ne $value) { return $value }
    }
    return $Default
}

function Copy-DeploymentValue {
    param($Value)

    if ($null -eq $Value) { return $null }

    if ($Value -is [System.Collections.IDictionary]) {
        $copy = [ordered]@{}
        foreach ($key in $Value.Keys) {
            $copy[[string]$key] = Copy-DeploymentValue -Value $Value[$key]
        }
        return $copy
    }

    if ($Value -is [string] -or $Value -is [System.ValueType]) { return $Value }

    if ($Value -is [System.Collections.IEnumerable]) {
        $items = [System.Collections.Generic.List[object]]::new()
        foreach ($item in $Value) { $items.Add((Copy-DeploymentValue -Value $item)) }
        return @($items.ToArray())
    }

    return $Value
}

function Get-DeploymentSolutionRoot {
    return $script:SolutionRoot
}

function Get-DeploymentSettingsPath {
    if (-not [string]::IsNullOrWhiteSpace($env:REPEATERS_DEPLOY_SETTINGS)) {
        return [System.IO.Path]::GetFullPath($env:REPEATERS_DEPLOY_SETTINGS)
    }
    return Join-Path $script:SolutionRoot ".private/deployment/deploy.settings.psd1"
}

function Get-DeploymentProfileDirectory {
    if (-not [string]::IsNullOrWhiteSpace($env:REPEATERS_DEPLOY_PROFILE_DIR)) {
        return [System.IO.Path]::GetFullPath($env:REPEATERS_DEPLOY_PROFILE_DIR)
    }
    $settingsDirectory = Split-Path -Parent (Get-DeploymentSettingsPath)
    return Join-Path $settingsDirectory 'profiles'
}

function Test-DeploymentProfileName {
    param([string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { return $false }
    if ($Name -in @('.', '..')) { return $false }
    return $Name.IndexOfAny([System.IO.Path]::GetInvalidFileNameChars()) -lt 0
}

function Get-DeploymentProfileFilePath {
    param([Parameter(Mandatory)][string]$Name)

    if (-not (Test-DeploymentProfileName -Name $Name)) {
        throw ("Invalid deployment profile name '{0}': use a file-name-safe name." -f $Name)
    }
    return Join-Path (Get-DeploymentProfileDirectory) ($Name + '.psd1')
}

function Save-DeploymentProfileFile {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)] $ProfileData
    )

    $path = Get-DeploymentProfileFilePath -Name $Name
    $directory = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }
    else {
        $existing = @(Get-ChildItem -LiteralPath $directory -Filter '*.psd1' -File | Where-Object { $_.BaseName -ieq $Name } | Select-Object -First 1)
        if ($existing.Count -gt 0) { $path = $existing[0].FullName }
    }

    $content = ConvertTo-DeploymentPsd1Text -Value $ProfileData
    [System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($false))
    return $path
}

function Get-DeploymentDraftDirectory {
    $settingsDirectory = Split-Path -Parent (Get-DeploymentSettingsPath)
    return Join-Path $settingsDirectory 'drafts'
}

function Get-DeploymentProfileDraftPath {
    param([Parameter(Mandatory)][string]$Name)

    if (-not (Test-DeploymentProfileName -Name $Name)) {
        throw ("Invalid deployment profile name '{0}': use a file-name-safe name." -f $Name)
    }
    return Join-Path (Get-DeploymentDraftDirectory) ($Name + '.psd1')
}

function Save-DeploymentProfileDraft {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)] $ProfileData
    )

    $path = Get-DeploymentProfileDraftPath -Name $Name
    $directory = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }
    $content = ConvertTo-DeploymentPsd1Text -Value $ProfileData
    [System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($false))
    return $path
}

function Read-DeploymentProfileDraft {
    param([Parameter(Mandatory)][string]$Name)

    $path = Get-DeploymentProfileDraftPath -Name $Name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    try {
        $data = Import-PowerShellDataFile -LiteralPath $path
    }
    catch {
        Write-Warning ("Ignoring invalid deployment profile draft '{0}': {1}" -f $path, $_.Exception.Message)
        return $null
    }
    if (-not ($data -is [System.Collections.IDictionary])) { return $null }
    return Copy-DeploymentValue -Value $data
}

function Remove-DeploymentProfileDraft {
    param([Parameter(Mandatory)][string]$Name)

    $path = Get-DeploymentProfileDraftPath -Name $Name
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        Remove-Item -LiteralPath $path -Force
    }
}

function Set-DeploymentDraftContext {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)]$ProfileData
    )

    $script:ActiveDraftName = $Name
    $script:ActiveDraftData = $ProfileData
}

function Clear-DeploymentDraftContext {
    $script:ActiveDraftName = $null
    $script:ActiveDraftData = $null
}

function Save-ActiveDeploymentDraft {
    if ([string]::IsNullOrWhiteSpace($script:ActiveDraftName) -or $null -eq $script:ActiveDraftData) { return }
    try {
        [void](Save-DeploymentProfileDraft -Name $script:ActiveDraftName -ProfileData $script:ActiveDraftData)
    }
    catch {
        Write-Warning ("Could not save deployment profile draft: {0}" -f $_.Exception.Message)
    }
}

function Remove-DeploymentProfileFile {
    param([Parameter(Mandatory)][string]$Name)

    $path = Get-DeploymentProfileFilePath -Name $Name
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        Remove-Item -LiteralPath $path -Force
    }
}

function Read-DeploymentSettings {
    $path = Get-DeploymentSettingsPath
    $settings = [ordered]@{
        DefaultProfile = $null
        Profiles       = [ordered]@{}
    }

    $legacyProfiles = $null
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        $loaded = Import-PowerShellDataFile -LiteralPath $path
        if ($null -ne $loaded) {
            if (Test-DeploymentHasKey $loaded 'DefaultProfile') {
                $settings.DefaultProfile = $loaded['DefaultProfile']
            }
            if (Test-DeploymentHasKey $loaded 'Profiles' -and $loaded['Profiles'] -is [System.Collections.IDictionary]) {
                $legacyProfiles = Copy-DeploymentValue -Value $loaded['Profiles']
            }
        }
    }

    if ($null -ne $legacyProfiles -and $legacyProfiles.Count -gt 0) {
        foreach ($name in @($legacyProfiles.Keys)) {
            if (-not (Test-DeploymentProfileName -Name ([string]$name))) {
                Write-Warning ("Skipping legacy profile with an invalid file name: '{0}'" -f $name)
                continue
            }
            $profilePath = Get-DeploymentProfileFilePath -Name ([string]$name)
            if (-not (Test-Path -LiteralPath $profilePath -PathType Leaf)) {
                [void](Save-DeploymentProfileFile -Name ([string]$name) -ProfileData $legacyProfiles[$name])
            }
        }
        Save-DeploymentSettings -Settings ([ordered]@{ DefaultProfile = $settings.DefaultProfile })
    }

    $directory = Get-DeploymentProfileDirectory
    if (Test-Path -LiteralPath $directory -PathType Container) {
        foreach ($file in @(Get-ChildItem -LiteralPath $directory -Filter '*.psd1' -File | Sort-Object Name)) {
            try {
                $profileData = Import-PowerShellDataFile -LiteralPath $file.FullName
            }
            catch {
                Write-Warning ("Skipping invalid profile file '{0}': {1}" -f $file.FullName, $_.Exception.Message)
                continue
            }
            if (-not ($profileData -is [System.Collections.IDictionary])) { continue }

            if ($profileData.Contains('Profiles') -and $profileData['Profiles'] -is [System.Collections.IDictionary]) {
                foreach ($profileName in @($profileData['Profiles'].Keys | Sort-Object)) {
                    $data = $profileData['Profiles'][$profileName]
                    if ($data -is [System.Collections.IDictionary]) {
                        $settings.Profiles[[string]$profileName] = Copy-DeploymentValue -Value $data
                    }
                }
            }
            else {
                $settings.Profiles[$file.BaseName] = Copy-DeploymentValue -Value $profileData
            }
        }
    }

    foreach ($profileName in @($settings.Profiles.Keys)) {
        $profileData = $settings.Profiles[$profileName]
        if (-not ($profileData -is [System.Collections.IDictionary])) { continue }
        if (-not (Test-DeploymentHasKey $profileData 'Optimized')) {
            $legacyBuildMode = if (Test-DeploymentHasKey $profileData 'BuildMode') { [string]$profileData['BuildMode'] } else { '' }
            $profileData['Optimized'] = $legacyBuildMode -ine 'UnOptimized'
        }
        if (Test-DeploymentHasKey $profileData 'BuildMode') { $profileData.Remove('BuildMode') }
    }

    return $settings
}

function ConvertTo-DeploymentPsd1Text {
    param($Value, [int]$Level = 0)

    $indent = '    ' * $Level
    $childIndent = '    ' * ($Level + 1)

    if ($null -eq $Value) { return '$null' }
    if ($Value -is [bool]) { return $(if ($Value) { '$true' } else { '$false' }) }
    if ($Value -is [string]) { return "'" + $Value.Replace("'", "''") + "'" }
    if ($Value -is [int] -or $Value -is [long] -or $Value -is [double] -or $Value -is [decimal]) {
        return [string]$Value
    }

    if ($Value -is [System.Collections.IDictionary]) {
        if ($Value.Count -eq 0) { return '@{}' }
        $builder = [System.Text.StringBuilder]::new()
        [void]$builder.AppendLine('@{')
        foreach ($key in $Value.Keys) {
            $keyText = [string]$key
            if ($keyText -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
                $keyText = "'" + $keyText.Replace("'", "''") + "'"
            }
            $rendered = ConvertTo-DeploymentPsd1Text -Value $Value[$key] -Level ($Level + 1)
            [void]$builder.AppendLine("$childIndent$keyText = $rendered")
        }
        [void]$builder.Append($indent + '}')
        return $builder.ToString()
    }

    if ($Value -is [System.Collections.IEnumerable]) {
        $items = @($Value)
        if ($items.Count -eq 0) { return '@()' }
        $renderedItems = [System.Collections.Generic.List[string]]::new()
        foreach ($item in $items) {
            $renderedItems.Add((ConvertTo-DeploymentPsd1Text -Value $item -Level ($Level + 1)))
        }
        $builder = [System.Text.StringBuilder]::new()
        [void]$builder.AppendLine('@(')
        foreach ($item in $renderedItems) {
            [void]$builder.AppendLine("$childIndent$item")
        }
        [void]$builder.Append($indent + ')')
        return $builder.ToString()
    }

    throw "Cannot serialize value of type '$($Value.GetType().FullName)' to a PowerShell data file."
}

function Save-DeploymentSettings {
    param([Parameter(Mandatory)] $Settings)

    $path = Get-DeploymentSettingsPath
    $directory = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }

    $content = ConvertTo-DeploymentPsd1Text -Value $Settings
    [System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($false))
    return $path
}

function Test-DeploymentAbsoluteUrl {
    param([string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) { return $false }
    $uri = $null
    if (-not [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref]$uri)) { return $false }
    return $uri.Scheme -in @('http', 'https')
}

function ConvertTo-DeploymentTrailingSlash {
    param([string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) { return '' }
    $trimmed = $Value.Trim()
    if ($trimmed.EndsWith('/')) { return $trimmed }
    return $trimmed + '/'
}

function Get-DeploymentOrigin {
    param([string]$Url)

    if (-not (Test-DeploymentAbsoluteUrl $Url)) { return $null }
    $uri = [Uri]::new($Url)
    $origin = $uri.Scheme + '://' + $uri.Authority
    return $origin
}

function ConvertTo-DeploymentSecureString {
    param([string]$Text)

    $secure = [System.Security.SecureString]::new()
    foreach ($character in $Text.ToCharArray()) { $secure.AppendChar($character) }
    $secure.MakeReadOnly()
    return $secure
}

function ConvertFrom-DeploymentSecureString {
    param([Parameter(Mandatory)][System.Security.SecureString]$Value)

    $credential = [System.Management.Automation.PSCredential]::new('secret', $Value)
    return $credential.GetNetworkCredential().Password
}

function Resolve-DeploymentMapsKey {
    param(
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$Prompt,
        [switch]$NonInteractive
    )

    if ([string]::IsNullOrWhiteSpace($ProfileName)) { return $null }
    $secretName = Get-DeploymentMapsKeySecretName -ProfileName $ProfileName
    $stored = Get-DeploymentStoredMapsApiKey -ProfileName $ProfileName
    if (-not [string]::IsNullOrWhiteSpace($stored)) { return $stored }
    if (-not $Prompt) { return $null }

    if ($NonInteractive -or -not [Environment]::UserInteractive) {
        throw ("Deployment profile '{0}': Google Maps API key secret '{1}' is not stored or cannot be decrypted for this user/machine. Enter the key once with the interactive profile editor (build -ChangeDeployProfile)." -f $ProfileName, $secretName)
    }

    $warningMessage = "Google Maps API key secret '{0}' for profile '{1}' is missing or cannot be decrypted." -f $secretName, $ProfileName
    $instructionMessage = 'Enter the key once to store it encrypted for this user/machine; leave empty to skip.'
    $value = $null
    if (Get-Command GenXdev\Invoke-SpectrePrompt -ErrorAction SilentlyContinue) {
        Write-DeploymentSecretPromptHeader -Warning $warningMessage -Instruction $instructionMessage
        $value = Read-DeploymentTextPrompt -Title '>' -Secret
    }
    else {
        Write-DeploymentSecretPromptHeader -Warning $warningMessage -Instruction $instructionMessage -Plain
        $secure = Read-Host -AsSecureString '>'
        if ($null -ne $secure -and $secure.Length -gt 0) {
            $value = ConvertFrom-DeploymentSecureString -Value $secure
        }
    }
    if ([string]::IsNullOrWhiteSpace($value)) {
        Write-Warning ("Google Maps API key secret '{0}' was not stored; the generated repeater configuration keeps the placeholder key." -f $secretName)
        return $null
    }

    $trimmed = ([string]$value).Trim()
    $storedPath = Save-DeploymentSecret -SecretName $secretName -Password (ConvertTo-DeploymentSecureString -Text $trimmed)
    Microsoft.PowerShell.Utility\Write-Host ("Stored encrypted Google Maps API key secret '{0}' at {1}" -f $secretName, $storedPath)
    return $trimmed
}

function Get-DeploymentSecretDirectory {
    $settingsDirectory = Split-Path -Parent (Get-DeploymentSettingsPath)
    return Join-Path $settingsDirectory 'secrets'
}

function Get-DeploymentSecretFilePath {
    param([Parameter(Mandatory)][string]$SecretName)

    if (-not (Test-DeploymentProfileName -Name $SecretName)) {
        throw ("Invalid deployment password secret name '{0}': use a file-name-safe name." -f $SecretName)
    }
    return Join-Path (Get-DeploymentSecretDirectory) ($SecretName + '.dpapi')
}

function Save-DeploymentSecret {
    param(
        [Parameter(Mandatory)][string]$SecretName,
        [Parameter(Mandatory)][System.Security.SecureString]$Password
    )

    $path = Get-DeploymentSecretFilePath -SecretName $SecretName
    $directory = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }
    $encrypted = ConvertFrom-SecureString -SecureString $Password
    [System.IO.File]::WriteAllText($path, $encrypted, [System.Text.UTF8Encoding]::new($false))
    return $path
}

function Remove-DeploymentSecret {
    param([Parameter(Mandatory)][string]$SecretName)

    $path = Get-DeploymentSecretFilePath -SecretName $SecretName
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        Remove-Item -LiteralPath $path -Force
    }
}

function Test-DeploymentSecretAvailable {
    param([Parameter(Mandatory)][string]$SecretName)

    if (-not (Test-DeploymentProfileName -Name $SecretName)) { return $false }
    $path = Get-DeploymentSecretFilePath -SecretName $SecretName
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $false }

    try {
        $raw = [System.IO.File]::ReadAllText($path).Trim()
        if ([string]::IsNullOrWhiteSpace($raw)) { return $false }
        $null = ConvertTo-SecureString -String $raw -ErrorAction Stop
        return $true
    }
    catch {
        return $false
    }
}

function Read-DeploymentPasswordInteractive {
    param([Parameter(Mandatory)][string]$SecretName)

    $warningMessage = "Sftp deployment needs a password for secret '{0}'." -f $SecretName
    $instructionMessage = 'Leave empty to cancel; use the OpenSsh transport if your server authenticates with SSH keys/certificates.'
    if (Get-Command GenXdev\Invoke-SpectrePrompt -ErrorAction SilentlyContinue) {
        Write-DeploymentSecretPromptHeader -Warning $warningMessage -Instruction $instructionMessage
        $plain = Read-DeploymentTextPrompt -Title '>' -Secret
        if ([string]::IsNullOrEmpty($plain)) { throw 'Password entry was skipped; deploy cancelled.' }
        return ConvertTo-DeploymentSecureString -Text $plain
    }

    Write-DeploymentSecretPromptHeader -Warning $warningMessage -Instruction $instructionMessage -Plain
    $secure = Read-Host -AsSecureString '>'
    if ($null -eq $secure -or $secure.Length -eq 0) { throw 'Password entry was skipped; deploy cancelled.' }
    return $secure
}

function Get-DeploymentSecret {
    param(
        [Parameter(Mandatory)][string]$SecretName,
        [switch]$NonInteractive
    )

    if ([string]::IsNullOrWhiteSpace($SecretName)) {
        throw 'Deployment password secret name is required.'
    }

    $path = Get-DeploymentSecretFilePath -SecretName $SecretName
    if (Test-Path -LiteralPath $path -PathType Leaf) {
        try {
            $raw = [System.IO.File]::ReadAllText($path).Trim()
            if (-not [string]::IsNullOrWhiteSpace($raw)) {
                return ConvertTo-SecureString -String $raw -ErrorAction Stop
            }
        }
        catch {
            # fall through to the password prompt
        }
    }

    if ($NonInteractive) {
        throw ("Deployment password secret '{0}' is not stored or cannot be decrypted for this user/machine." -f $SecretName)
    }

    $secure = Read-DeploymentPasswordInteractive -SecretName $SecretName
    $storedPath = Save-DeploymentSecret -SecretName $SecretName -Password $secure
    Microsoft.PowerShell.Utility\Write-Host ("Stored encrypted deployment password secret '{0}' at {1}" -f $SecretName, $storedPath)
    return $secure
}

function Get-DeploymentDefaultSecretName {
    param([string]$ProfileName, [string]$Prefix = 'repeaters-')

    $normalized = ([string]$ProfileName).ToLowerInvariant() -replace '[^a-z0-9._-]+', '-'
    return $Prefix + $normalized
}

function Get-DeploymentMapsKeySecretName {
    param([Parameter(Mandatory)][string]$ProfileName)

    return Get-DeploymentDefaultSecretName -ProfileName $ProfileName -Prefix 'maps-'
}

function Get-DeploymentStoredMapsApiKey {
    param([Parameter(Mandatory)][string]$ProfileName)

    $secretName = Get-DeploymentMapsKeySecretName -ProfileName $ProfileName
    $path = Get-DeploymentSecretFilePath -SecretName $secretName
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    try {
        $raw = [System.IO.File]::ReadAllText($path).Trim()
        if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
        $secure = ConvertTo-SecureString -String $raw -ErrorAction Stop
        $value = ConvertFrom-DeploymentSecureString -Value $secure
        if ([string]::IsNullOrWhiteSpace($value) -or $value.Trim() -eq $script:GoogleMapsApiKeyPlaceholder) { return $null }
        return $value.Trim()
    }
    catch {
        return $null
    }
}

function Test-DeploymentMapsKeySecretAvailable {
    param([Parameter(Mandatory)][string]$ProfileName)

    return -not [string]::IsNullOrWhiteSpace((Get-DeploymentStoredMapsApiKey -ProfileName $ProfileName))
}

# ---------------------------------------------------------------------------
# Profile selection and validation
# ---------------------------------------------------------------------------

function Get-DeploymentProfileNames {
    param($Settings)

    if ($null -eq $Settings -or $null -eq $Settings.Profiles) { return @() }
    return @($Settings.Profiles.Keys | Sort-Object)
}

function Get-DeploymentProfileDefinition {
    param($Settings, [string]$Name)

    if ($null -eq $Settings -or $null -eq $Settings.Profiles) { return $null }
    if (-not (Test-DeploymentHasKey $Settings.Profiles $Name)) { return $null }
    return $Settings.Profiles[$Name]
}

function Test-DeploymentProfileOptimized {
    param($ProfileData)

    if ($null -eq $ProfileData -or -not ($ProfileData -is [System.Collections.IDictionary])) { return $true }
    if (Test-DeploymentHasKey $ProfileData 'Optimized') { return [bool]$ProfileData['Optimized'] }
    if (Test-DeploymentHasKey $ProfileData 'BuildMode') { return ([string]$ProfileData['BuildMode'] -ine 'UnOptimized') }
    return $true
}

function Get-DeploymentProfileMenuLabel {
    param(
        [Parameter(Mandatory)][string]$Name,
        $ProfileData
    )

    $modeLabel = if (Test-DeploymentProfileOptimized -ProfileData $ProfileData) { 'Optimized' } else { 'UnOptimized' }
    $siteUrl = [string](Get-DeploymentValue $ProfileData 'SiteUrl' '')
    if ([string]::IsNullOrWhiteSpace($siteUrl)) { return ("{0} ({1})" -f $Name, $modeLabel) }
    return ("{0} ({1}) {2}" -f $Name, $modeLabel, $siteUrl)
}

function Select-DeploymentProfileMenu {
    param(
        [Parameter(Mandatory)][string]$WorkspaceRoot,
        [string]$ActiveProfile,
        [string]$Title = 'Select deployment profile',
        [switch]$AllowCancel,
        [switch]$NonInteractive
    )

    if (-not [Environment]::UserInteractive -or $NonInteractive) {
        throw 'Cannot show the deployment profile menu in a non-interactive session.'
    }

    while ($true) {
        $settings = Read-DeploymentSettings
        $names = @(Get-DeploymentProfileNames -Settings $settings)
        $defaultProfile = [string]$settings.DefaultProfile

        $labelToName = @{}
        $nameToLabel = @{}
        $choices = [System.Collections.Generic.List[string]]::new()
        foreach ($name in $names) {
            $definition = Get-DeploymentProfileDefinition -Settings $settings -Name $name
            $label = Get-DeploymentProfileMenuLabel -Name $name -ProfileData $definition
            $labelToName[$label] = $name
            $nameToLabel[$name] = $label
            $choices.Add($label)
        }
        $choices.Add('+ New profile')

        $highlight = [System.Collections.Generic.List[string]]::new()
        if (-not [string]::IsNullOrWhiteSpace($ActiveProfile) -and $nameToLabel.ContainsKey($ActiveProfile)) {
            $highlight.Add($nameToLabel[$ActiveProfile])
        }
        elseif (-not [string]::IsNullOrWhiteSpace($defaultProfile) -and $nameToLabel.ContainsKey($defaultProfile)) {
            $highlight.Add($nameToLabel[$defaultProfile])
        }

        $choice = Read-DeploymentMenuChoice -Title $Title -Choices @($choices.ToArray()) -Highlighted @($highlight.ToArray()) -BackLabel '.. Cancel'
        if ($null -eq $choice) { return $null }

        if ($choice -eq '+ New profile') {
            $newName = Read-DeploymentTextPrompt -Title 'New deployment profile name' -Default ''
            if ([string]::IsNullOrWhiteSpace($newName)) { continue }
            $newName = $newName.Trim()
            if (-not (Test-DeploymentProfileName -Name $newName)) {
                GenXdev\Write-SpectreMarkupLine -Message '[red]Profile names must be file-name-safe.[/]'
                continue
            }
            if (Test-DeploymentHasKey $settings.Profiles $newName) {
                GenXdev\Write-SpectreMarkupLine -Message ("[red]Profile '{0}' already exists.[/]" -f (ConvertTo-DeploymentMarkup $newName))
                continue
            }
            $saved = Invoke-DeploymentProfileWizard -Name $newName -WorkspaceRoot $WorkspaceRoot -NonInteractive:$NonInteractive
            if ($saved) { return $saved }
            if ($AllowCancel) { return $null }
            continue
        }

        if ($labelToName.ContainsKey($choice)) { return $labelToName[$choice] }
    }
}

function Resolve-DeploymentProfile {
    param(
        [string]$DeployProfile,
        [switch]$Deploy,
        [switch]$NonInteractive,
        [switch]$AllowWizard,
        [string]$WorkspaceRoot
    )

    $settings = Read-DeploymentSettings
    $requested = $DeployProfile
    $explicit = -not [string]::IsNullOrWhiteSpace($requested)

    if (-not $explicit -and -not [string]::IsNullOrWhiteSpace($env:REPEATERS_DEPLOY_PROFILE)) {
        $requested = $env:REPEATERS_DEPLOY_PROFILE
        $explicit = $true
    }

    if ([string]::IsNullOrWhiteSpace($requested) -and $Deploy.IsPresent) {
        if ($AllowWizard -and [Environment]::UserInteractive -and -not $NonInteractive) {
            $selected = Select-DeploymentProfileMenu `
                -WorkspaceRoot $(if ($WorkspaceRoot) { $WorkspaceRoot } else { $script:SolutionRoot }) `
                -Title 'Select deployment profile' `
                -NonInteractive:$NonInteractive
            if ([string]::IsNullOrWhiteSpace($selected)) {
                throw 'Deployment profile selection was cancelled.'
            }
            $requested = $selected
            $explicit = $true
        }
        else {
            $requested = [string]$settings.DefaultProfile
        }
    }

    if ([string]::IsNullOrWhiteSpace($requested)) {
        $requested = [string]$settings.DefaultProfile
    }

    if ([string]::IsNullOrWhiteSpace($requested)) {
        $names = @(Get-DeploymentProfileNames -Settings $settings)
        if ($names.Count -eq 1) { $requested = $names[0] }
    }

    $settings = Read-DeploymentSettings
    $definition = if (-not [string]::IsNullOrWhiteSpace($requested)) {
        Get-DeploymentProfileDefinition -Settings $settings -Name $requested
    } else { $null }

    if ($null -eq $definition) {
        $missing = -not [string]::IsNullOrWhiteSpace($requested)
        $needsWizard = $Deploy.IsPresent -or $explicit -or ($missing -and $Deploy.IsPresent)

        if ($needsWizard -or $missing) {
            $displayName = if ($null -ne $requested) { [string]$requested } else { '' }
            Microsoft.PowerShell.Utility\Write-Host ("can't find deployment `"{0}`"" -f $displayName)

            if ($AllowWizard -and [Environment]::UserInteractive -and -not $NonInteractive) {
                $wizardName = $displayName
                if ([string]::IsNullOrWhiteSpace($wizardName)) {
                    $wizardName = Read-DeploymentTextPrompt -Title 'Deployment profile name' -Default ''
                }
                if (-not [string]::IsNullOrWhiteSpace($wizardName)) {
                    $createdName = Invoke-DeploymentProfileWizard `
                        -Name $wizardName `
                        -WorkspaceRoot $(if ($WorkspaceRoot) { $WorkspaceRoot } else { $script:SolutionRoot }) `
                        -NonInteractive:$NonInteractive
                    if (-not [string]::IsNullOrWhiteSpace($createdName)) {
                        $settings = Read-DeploymentSettings
                        $definition = Get-DeploymentProfileDefinition -Settings $settings -Name $createdName
                        $requested = $createdName
                    }
                }
            }
        }

        if ($null -eq $definition) {
            if ($Deploy.IsPresent -or $explicit) {
                if (-not [Environment]::UserInteractive -or $NonInteractive) {
                    throw ("Deployment profile '{0}' was not found." -f [string]$requested)
                }
                return $null
            }
            return $null
        }
    }

    $canonicalName = @($settings.Profiles.Keys | Where-Object { $_ -ieq $requested } | Select-Object -First 1)
    if ($canonicalName.Count -gt 0) { $requested = [string]$canonicalName[0] }

    return [PSCustomObject]@{
        Name         = $requested
        Definition   = $definition
        Settings     = $settings
        SettingsPath = Get-DeploymentSettingsPath
    }
}

# ---------------------------------------------------------------------------
# Repeater registry and profile API topology
# ---------------------------------------------------------------------------

function Get-DeploymentDefaultPwaConfigurationPath {
    param([Parameter(Mandatory)][string]$ProjectRoot)

    return Join-Path $ProjectRoot '.defaults-config/.PWA-configuration.json'
}

function Get-DeploymentPwaConfigurationTemplatePath {
    param([Parameter(Mandatory)][string]$ProjectRoot)

    $defaultPath = Get-DeploymentDefaultPwaConfigurationPath -ProjectRoot $ProjectRoot
    if (Test-Path -LiteralPath $defaultPath -PathType Leaf) { return $defaultPath }
    return Join-Path $ProjectRoot '.PWA-configuration.json'
}

function Get-DeploymentDefaultRepeatersRegistryPath {
    param([Parameter(Mandatory)][string]$ProjectRoot)

    return Join-Path $ProjectRoot '.defaults-config/repeaters.json'
}

function Read-RepeatersRegistry {
    param([Parameter(Mandatory)][string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Repeater registry not found: $Path"
    }

    $text = Get-Content -LiteralPath $Path -Raw
    $registry = $text | ConvertFrom-Json -AsHashtable -Depth 100
    if (-not ($registry -is [System.Collections.IDictionary])) {
        throw "Invalid repeater registry: $Path"
    }
    return $registry
}

function Write-RepeatersRegistry {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)]$Registry
    )

    $json = $Registry | ConvertTo-Json -Depth 100
    [System.IO.File]::WriteAllText($Path, $json + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
}

function New-DefaultRepeaterEndpoints {
    return [ordered]@{
        config           = 'api/config'
        info             = 'api/info'
        events           = 'api/events'
        history          = 'api/history'
        telemetryHistory = 'api/telemetry/history'
        recordings       = 'api/recordings/{id}'
        historyIndex     = 'history/index.json'
        historyRoot      = 'history/'
        profile          = 'repeater-info.json'
        whep             = 'api/live/whep'
        flv              = 'api/live/flv'
        aprsEvents       = 'api/aprs/events'
        aprsStations     = 'api/aprs/stations'
    }
}

function Get-RepeaterTopologyDefaults {
    param(
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$PwaConfigurationPath
    )

    $registryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $ProjectRoot
    $registry = Read-RepeatersRegistry -Path $registryPath
    $reverseEndpoints = @()

    if (Test-Path -LiteralPath $PwaConfigurationPath -PathType Leaf) {
        $configuration = Get-Content -LiteralPath $PwaConfigurationPath -Raw |
            ConvertFrom-Json -AsHashtable -Depth 100
        $plugins = @(Get-DeploymentValue $configuration 'Plugins' @())
        foreach ($plugin in $plugins) {
            if ([string](Get-DeploymentValue $plugin 'PluginName' '') -eq 'PWAMetaPlugin') {
                $pluginConfig = Get-DeploymentValue $plugin 'PluginConfiguration' $null
                $webServer = Get-DeploymentValue $pluginConfig 'WebServer' $null
                $reverseEndpoints = @(Get-DeploymentValue $webServer 'ReverseProxyEndpoints' @())
                break
            }
        }
    }

    $result = [ordered]@{}
    foreach ($entry in @(Get-DeploymentValue $registry 'repeaters' @())) {
        $id = [string](Get-DeploymentValue $entry 'id' '')
        if ([string]::IsNullOrWhiteSpace($id)) { continue }
        $apiBase = [string](Get-DeploymentValue $entry 'apiBase' '')
        if ($apiBase.Length -gt 0 -and -not $apiBase.EndsWith('/')) { $apiBase += '/' }

        $upstream = ''
        $aprsBase = ''
        $apiPath = $apiBase + 'api/'
        $aprsPath = $apiBase + 'api/aprs/'
        foreach ($endpoint in $reverseEndpoints) {
            $path = [string](Get-DeploymentValue $endpoint 'Path' '')
            $target = [string](Get-DeploymentValue $endpoint 'TargetUrl' '')
            if ($path -ieq $aprsPath) {
                $aprsBase = $target -replace '\{R:1\}$', ''
            }
            elseif ($path -ieq $apiPath) {
                $suffix = 'api/{R:1}'
                if ($target.EndsWith($suffix)) {
                    $upstream = $target.Substring(0, $target.Length - $suffix.Length)
                }
            }
        }

        $result[$id] = [ordered]@{
            Enabled             = $true
            LocalApiProxyPrefix = $apiBase
            UpstreamOrigin      = $upstream
            AprsBaseUrl         = $aprsBase
        }
    }

    return $result
}

function Resolve-RepeatersPlan {
    param(
        [Parameter(Mandatory)]$RegistryTemplate,
        $ProfileData,
        [string]$ProfileName = '',
        [switch]$PromptForMapsKey,
        [switch]$NonInteractive,
        [switch]$SkipMapsKey
    )

    $repeatersSection = $null
    if ($null -ne $ProfileData) {
        $repeatersSection = Get-DeploymentValue $ProfileData 'Repeaters' $null
    }

    if ($null -eq $repeatersSection) {
        $registryCopy = Copy-DeploymentValue -Value $RegistryTemplate
        return [PSCustomObject]@{
            HasProfileApi   = $false
            ApiMode         = 'Proxy'
            Registry        = $registryCopy
            EnabledIds      = @()
            DirectOrigins   = @()
            ProxyEndpoints  = $null
            Shortcuts       = $null
            EnabledEntries  = @()
        }
    }

    $apiMode = [string](Get-DeploymentValue $repeatersSection 'ApiMode' 'Proxy')
    if ($apiMode -notin @('Proxy', 'Direct')) {
        throw ("Deployment profile '{0}': Repeaters.ApiMode must be 'Proxy' or 'Direct'." -f $ProfileName)
    }

    $entries = Get-DeploymentValue $repeatersSection 'Entries' ([ordered]@{})
    $extraRepeaters = @(Get-DeploymentValue $repeatersSection 'ExtraRepeaters' @())
    $resolvedMapsKey = $null
    if (-not $SkipMapsKey -and -not [string]::IsNullOrWhiteSpace($ProfileName)) {
        $resolvedMapsKey = Resolve-DeploymentMapsKey `
            -ProfileName $ProfileName `
            -Prompt:$PromptForMapsKey `
            -NonInteractive:$NonInteractive
    }

    $candidates = [System.Collections.Generic.List[object]]::new()
    foreach ($entry in @(Get-DeploymentValue $RegistryTemplate 'repeaters' @())) {
        $candidates.Add([PSCustomObject]@{ Entry = $entry; IsExtra = $false })
    }
    foreach ($extra in $extraRepeaters) {
        $candidates.Add([PSCustomObject]@{ Entry = $extra; IsExtra = $true })
    }

    $enabledEntries = [System.Collections.Generic.List[object]]::new()
    $allEntries = [System.Collections.Generic.List[object]]::new()
    $seenIds = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)

    foreach ($candidate in $candidates) {
        $templateEntry = $candidate.Entry
        $id = ([string](Get-DeploymentValue $templateEntry 'id' '')).ToLowerInvariant()
        if ([string]::IsNullOrWhiteSpace($id)) {
            throw ("Deployment profile '{0}': every repeater needs an id." -f $ProfileName)
        }
        if (-not $seenIds.Add($id)) {
            throw ("Deployment profile '{0}': duplicate repeater id '{1}'." -f $ProfileName, $id)
        }

        $topology = if (Test-DeploymentHasKey $entries $id) { $entries[$id] } else { [ordered]@{} }
        if ($null -eq $topology -or -not ($topology -is [System.Collections.IDictionary])) { $topology = [ordered]@{} }

        $enabled = [bool](Get-DeploymentValue $topology 'Enabled' $true)
        $entry = Copy-DeploymentValue -Value $templateEntry
        $entry['id'] = $id
        if (-not $entry.Contains('endpoints') -or $null -eq $entry['endpoints']) {
            $entry['endpoints'] = New-DefaultRepeaterEndpoints
        }
        else {
            $endpoints = Copy-DeploymentValue -Value $entry['endpoints']
            $entry['endpoints'] = $endpoints
        }

        $upstream = [string](Get-DeploymentValue $topology 'UpstreamOrigin' (Get-DeploymentValue $entry 'UpstreamOrigin' ''))
        $upstream = ConvertTo-DeploymentTrailingSlash $upstream

        $localApiProxyPrefix = [string](Get-DeploymentValue $topology 'LocalApiProxyPrefix' (Get-DeploymentValue $templateEntry 'apiBase' ''))
        if ($localApiProxyPrefix.Length -gt 0 -and -not $localApiProxyPrefix.EndsWith('/')) { $localApiProxyPrefix += '/' }

        $aprsBase = $null
        if (Test-DeploymentHasKey $topology 'AprsBaseUrl') {
            $aprsBase = [string]$topology['AprsBaseUrl']
        }
        elseif (Test-DeploymentHasKey $entry 'AprsBaseUrl') {
            $aprsBase = [string]$entry['AprsBaseUrl']
            $entry.Remove('AprsBaseUrl')
        }

        $endpointOverrides = Get-DeploymentValue $topology 'Endpoints' $null
        if ($endpointOverrides -is [System.Collections.IDictionary]) {
            foreach ($key in $endpointOverrides.Keys) {
                $value = $endpointOverrides[$key]
                if ($null -eq $value -or [string]::IsNullOrWhiteSpace([string]$value)) {
                    if ($entry['endpoints'].Contains([string]$key)) { $entry['endpoints'].Remove([string]$key) }
                }
                else {
                    $entry['endpoints'][[string]$key] = [string]$value
                }
            }
        }

        if (-not [string]::IsNullOrWhiteSpace($resolvedMapsKey)) {
            $entry['googleMapsApiKey'] = $resolvedMapsKey
        }

        if (-not $enabled) {
            $allEntries.Add([PSCustomObject]@{ Id = $id; Entry = $entry; Topology = $topology; Upstream = $upstream; AprsBase = $aprsBase; Enabled = $false })
            continue
        }

        $hasAprs = $entry['endpoints'].Contains('aprsEvents') -and $entry['endpoints'].Contains('aprsStations')

        if ($apiMode -eq 'Proxy') {
            if ($localApiProxyPrefix -match '^[a-z][a-z0-9+.-]*://') {
                throw ("Deployment profile '{0}': repeater '{1}' LocalApiProxyPrefix must be relative in Proxy mode." -f $ProfileName, $id)
            }
            $entry['apiBase'] = $localApiProxyPrefix
            if ([string]::IsNullOrWhiteSpace($upstream) -or -not (Test-DeploymentAbsoluteUrl $upstream)) {
                throw ("Deployment profile '{0}': Repeaters.Entries.{1}.UpstreamOrigin must be an absolute URL in Proxy mode." -f $ProfileName, $id)
            }
            if ($hasAprs -and $null -eq $aprsBase) {
                $aprsBase = ConvertTo-DeploymentTrailingSlash ($upstream + 'api/aprs/')
            }
        }
        else {
            if (-not (Test-DeploymentAbsoluteUrl $upstream)) {
                throw ("Deployment profile '{0}': Repeaters.Entries.{1}.UpstreamOrigin must be an absolute URL in Direct mode." -f $ProfileName, $id)
            }
            $entry['apiBase'] = $upstream
        }

        if ($hasAprs -and -not [string]::IsNullOrWhiteSpace($aprsBase)) {
            $aprsBase = ConvertTo-DeploymentTrailingSlash $aprsBase
            if ($apiMode -eq 'Direct') {
                if (-not (Test-DeploymentAbsoluteUrl $aprsBase)) {
                    throw ("Deployment profile '{0}': Repeaters.Entries.{1}.AprsBaseUrl must be an absolute URL in Direct mode." -f $ProfileName, $id)
                }
                $entry['endpoints']['aprsEvents'] = $aprsBase + 'events'
                $entry['endpoints']['aprsStations'] = $aprsBase + 'stations'
            }
        }
        elseif ($hasAprs) {
            $entry['endpoints'].Remove('aprsEvents')
            $entry['endpoints'].Remove('aprsStations')
            $aprsBase = ''
        }

        $enabledEntries.Add([PSCustomObject]@{
            Id       = $id
            Entry    = $entry
            Topology = $topology
            Upstream = $upstream
            AprsBase = $aprsBase
            Enabled  = $true
        })
        $allEntries.Add($enabledEntries[$enabledEntries.Count - 1])
    }

    if ($enabledEntries.Count -eq 0) {
        throw ("Deployment profile '{0}': at least one repeater must be enabled." -f $ProfileName)
    }

    $enabledIds = @($enabledEntries | ForEach-Object { $_.Id })
    $defaultId = ([string](Get-DeploymentValue $repeatersSection 'DefaultRepeaterId' (Get-DeploymentValue $RegistryTemplate 'defaultRepeaterId' $enabledIds[0]))).ToLowerInvariant()
    if ($defaultId -notin $enabledIds) {
        throw ("Deployment profile '{0}': DefaultRepeaterId '{1}' is not enabled." -f $ProfileName, $defaultId)
    }

    $registry = [ordered]@{}
    $registry['defaultRepeaterId'] = $defaultId
    $registry['repeaters'] = @($enabledEntries | ForEach-Object { $_.Entry })

    $proxyEndpoints = @()
    $directOrigins = [System.Collections.Generic.List[string]]::new()

    if ($apiMode -eq 'Proxy') {
        $proxyList = [System.Collections.Generic.List[object]]::new()

        foreach ($item in $enabledEntries) {
            if ($item.Entry['endpoints'].Contains('aprsEvents') -and -not [string]::IsNullOrWhiteSpace($item.AprsBase)) {
                $proxyList.Add([ordered]@{
                    Path      = $item.Entry['apiBase'] + 'api/aprs/'
                    TargetUrl = $item.AprsBase + '{R:1}'
                })
            }
        }

        foreach ($item in $enabledEntries) {
            $apiBase = [string]$item.Entry['apiBase']
            $upstream = $item.Upstream
            $proxyList.Add([ordered]@{ Path = $apiBase + 'api/'; TargetUrl = $upstream + 'api/{R:1}' })
            $proxyList.Add([ordered]@{ Path = $apiBase + 'history/'; TargetUrl = $upstream + 'history/{R:1}' })
            $proxyList.Add([ordered]@{ Path = $apiBase + 'repeater-info.json'; TargetUrl = $upstream + 'repeater-info.json' })
        }

        $proxyEndpoints = @($proxyList.ToArray())
    }
    else {
        $originSet = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($item in $enabledEntries) {
            $origin = Get-DeploymentOrigin $item.Upstream
            if ($origin -and $originSet.Add($origin)) { $directOrigins.Add($origin) }
            if (-not [string]::IsNullOrWhiteSpace($item.AprsBase)) {
                $aprsOrigin = Get-DeploymentOrigin $item.AprsBase
                if ($aprsOrigin -and $originSet.Add($aprsOrigin)) { $directOrigins.Add($aprsOrigin) }
            }
        }
    }

    $shortcuts = @($enabledEntries | ForEach-Object {
            $name = [string](Get-DeploymentValue $_.Entry 'name' $_.Id)
            [ordered]@{
                Url         = '/#/map/google/' + $_.Id
                Name        = $name
                Description = 'Open ' + $name + ' statuspage'
            }
        })

    return [PSCustomObject]@{
        HasProfileApi  = $true
        ApiMode        = $apiMode
        Registry       = $registry
        EnabledIds     = $enabledIds
        DirectOrigins  = @($directOrigins.ToArray())
        ProxyEndpoints = $proxyEndpoints
        Shortcuts      = $shortcuts
        EnabledEntries = @($enabledEntries.ToArray())
    }
}

function Write-RepeatersRuntimeConfig {
    param(
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$OutDir,
        $ProfileData,
        [string]$ProfileName = '',
        [switch]$NonInteractive
    )

    $registryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $ProjectRoot
    $template = Read-RepeatersRegistry -Path $registryPath
    $plan = Resolve-RepeatersPlan `
        -RegistryTemplate $template `
        -ProfileData $ProfileData `
        -ProfileName $ProfileName `
        -PromptForMapsKey `
        -NonInteractive:$NonInteractive

    $outPath = Join-Path $OutDir 'repeaters.json'
    $outDirectory = Split-Path -Parent $outPath
    if (-not (Test-Path -LiteralPath $outDirectory)) {
        [void][System.IO.Directory]::CreateDirectory($outDirectory)
    }

    $json = $plan.Registry | ConvertTo-Json -Depth 100
    [System.IO.File]::WriteAllText($outPath, $json + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
    return $plan
}

function Assert-RepeatersDeploymentValid {
    param(
        [Parameter(Mandatory)][string]$RegistryPath,
        [Parameter(Mandatory)][string]$ProfileName
    )

    if (-not (Test-Path -LiteralPath $RegistryPath -PathType Leaf)) {
        throw ("Deployment profile '{0}': generated repeaters.json not found at {1}." -f $ProfileName, $RegistryPath)
    }

    $registry = Read-RepeatersRegistry -Path $RegistryPath
    foreach ($entry in @(Get-DeploymentValue $registry 'repeaters' @())) {
        $key = [string](Get-DeploymentValue $entry 'googleMapsApiKey' '')
        if ([string]::IsNullOrWhiteSpace($key) -or $key -eq $script:GoogleMapsApiKeyPlaceholder) {
            throw ("Deployment profile '{0}': repeater '{1}' has no Google Maps API key. Enter the key interactively with the profile editor so it is stored encrypted for this user/machine." -f $ProfileName, [string](Get-DeploymentValue $entry 'id' '?'))
        }
    }
}

# ---------------------------------------------------------------------------
# Preprocessing metadata plan
# ---------------------------------------------------------------------------

function Merge-CspOrigins {
    param(
        [string]$Csp,
        [string[]]$Origins
    )

    if ([string]::IsNullOrWhiteSpace($Csp) -or $null -eq $Origins -or $Origins.Count -eq 0) {
        return $Csp
    }

    $directives = @('connect-src', 'media-src')
    $parts = $Csp -split ';'
    for ($i = 0; $i -lt $parts.Count; $i++) {
        $part = $parts[$i].Trim()
        if ([string]::IsNullOrWhiteSpace($part)) { continue }
        $tokens = @($part -split '\s+' | Where-Object { $_ -ne '' })
        if ($tokens.Count -eq 0) { continue }
        if ($tokens[0] -notin $directives) { continue }

        $existing = @($tokens | Select-Object -Skip 1)
        foreach ($origin in $Origins) {
            if ([string]::IsNullOrWhiteSpace($origin)) { continue }
            if ($existing -notcontains $origin) {
                $tokens += $origin
                $existing += $origin
            }
        }
        $parts[$i] = ' ' + ($tokens -join ' ')
    }

    return (($parts | Where-Object { $_ -ne '' }) -join ';').Trim()
}

function Get-DeploymentMetaOverrides {
    param(
        [Parameter(Mandatory)][string]$ProfileName,
        [Parameter(Mandatory)]$ProfileData,
        [switch]$Optimized,
        [string]$ProjectRoot,
        [string]$PwaConfigurationPath
    )

    $result = [PSCustomObject]@{
        SiteUrl                    = $null
        RobotsIndex                = $null
        RobotsFollow               = $null
        VirtualDir                 = $null
        ServiceWorkerScope         = $null
        EnableHttpsRedirect        = $null
        WwwRedirect                = $null
        CspOrigins                 = @()
        CspOptimized               = $null
        CspUnoptimized             = $null
        HasProxyEndpoints          = $false
        ProxyEndpoints             = @()
        HasShortcuts               = $false
        Shortcuts                  = @()
        HasAssociatedWebAppsOpt    = $false
        AssociatedWebAppsOptimized = @()
        HasAssociatedWebAppsUnOpt  = $false
        AssociatedWebAppsUnoptimized = @()
    }

    $siteUrl = [string](Get-DeploymentValue $ProfileData 'SiteUrl' '')
    if (-not [string]::IsNullOrWhiteSpace($siteUrl)) {
        if (-not (Test-DeploymentAbsoluteUrl $siteUrl)) {
            throw ("Deployment profile '{0}': SiteUrl must be an absolute URL." -f $ProfileName)
        }
        $result.SiteUrl = $siteUrl
    }

    $robots = Get-DeploymentValue $ProfileData 'Robots' $null
    if ($robots -is [System.Collections.IDictionary]) {
        if (Test-DeploymentHasKey $robots 'Index') { $result.RobotsIndex = [bool]$robots['Index'] }
        if (Test-DeploymentHasKey $robots 'Follow') { $result.RobotsFollow = [bool]$robots['Follow'] }
    }

    if (Test-DeploymentHasKey $ProfileData 'VirtualDir') { $result.VirtualDir = [string]$ProfileData['VirtualDir'] }
    if (Test-DeploymentHasKey $ProfileData 'ServiceWorkerScope') { $result.ServiceWorkerScope = [string]$ProfileData['ServiceWorkerScope'] }
    if (Test-DeploymentHasKey $ProfileData 'EnableHttpsRedirect') { $result.EnableHttpsRedirect = [bool]$ProfileData['EnableHttpsRedirect'] }
    if (Test-DeploymentHasKey $ProfileData 'WwwRedirect') { $result.WwwRedirect = [bool]$ProfileData['WwwRedirect'] }
    if (Test-DeploymentHasKey $ProfileData 'CspOptimized') { $result.CspOptimized = [string]$ProfileData['CspOptimized'] }
    if (Test-DeploymentHasKey $ProfileData 'CspUnoptimized') { $result.CspUnoptimized = [string]$ProfileData['CspUnoptimized'] }

    $origins = [System.Collections.Generic.List[string]]::new()
    foreach ($origin in @(Get-DeploymentValue $ProfileData 'CspOrigins' @())) {
        if (-not [string]::IsNullOrWhiteSpace([string]$origin) -and -not $origins.Contains([string]$origin)) {
            $origins.Add([string]$origin)
        }
    }

    if (Test-DeploymentHasKey $ProfileData 'AssociatedWebAppsOptimized') {
        $result.HasAssociatedWebAppsOpt = $true
        $result.AssociatedWebAppsOptimized = @(Get-DeploymentValue $ProfileData 'AssociatedWebAppsOptimized' @())
    }
    if (Test-DeploymentHasKey $ProfileData 'AssociatedWebAppsUnoptimized') {
        $result.HasAssociatedWebAppsUnOpt = $true
        $result.AssociatedWebAppsUnoptimized = @(Get-DeploymentValue $ProfileData 'AssociatedWebAppsUnoptimized' @())
    }

    if (Test-DeploymentHasKey $ProfileData 'ReverseProxyEndpoints') {
        $result.HasProxyEndpoints = $true
        $result.ProxyEndpoints = @(Get-DeploymentValue $ProfileData 'ReverseProxyEndpoints' @())
    }
    else {
        $repeatersSection = Get-DeploymentValue $ProfileData 'Repeaters' $null
        if ($null -ne $repeatersSection) {
            $registryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $ProjectRoot
            $template = Read-RepeatersRegistry -Path $registryPath
            $plan = Resolve-RepeatersPlan -RegistryTemplate $template -ProfileData $ProfileData -ProfileName $ProfileName -SkipMapsKey
            $result.HasProxyEndpoints = $true
            $result.ProxyEndpoints = @($plan.ProxyEndpoints)
            $result.HasShortcuts = $true
            $result.Shortcuts = @($plan.Shortcuts)
            foreach ($origin in @($plan.DirectOrigins)) {
                if (-not [string]::IsNullOrWhiteSpace([string]$origin) -and -not $origins.Contains([string]$origin)) {
                    $origins.Add([string]$origin)
                }
            }
        }
    }

    $result.CspOrigins = @($origins.ToArray())
    return $result
}

function Merge-DeploymentPwaConfiguration {
    param(
        [Parameter(Mandatory)]$Configuration,
        [Parameter(Mandatory)][string]$ProfileName,
        [Parameter(Mandatory)]$ProfileData,
        [switch]$Optimized,
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$PwaConfigurationPath
    )

    $plugins = @(Get-DeploymentValue $Configuration 'Plugins' @())
    $metaPlugin = $plugins | Where-Object { [string](Get-DeploymentValue $_ 'PluginName' '') -ieq 'PWAMetaPlugin' } | Select-Object -First 1
    if ($null -eq $metaPlugin) { return $false }

    $pluginConfig = Get-DeploymentValue $metaPlugin 'PluginConfiguration' $null
    if (-not ($pluginConfig -is [System.Collections.IDictionary])) { return $false }
    $app = Get-DeploymentValue $pluginConfig 'AppMetaData' $null
    if (-not ($app -is [System.Collections.IDictionary])) { return $false }

    $overrides = Get-DeploymentMetaOverrides `
        -ProfileName $ProfileName `
        -ProfileData $ProfileData `
        -Optimized:$Optimized `
        -ProjectRoot $ProjectRoot `
        -PwaConfigurationPath $PwaConfigurationPath

    if (-not [string]::IsNullOrWhiteSpace([string]$overrides.SiteUrl)) {
        $oldSiteUrls = @(
            [string](Get-DeploymentValue $app 'SiteUrlOptimized' ''),
            [string](Get-DeploymentValue $app 'SiteUrlUnoptimized' '')
        ) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
        $newSiteUrl = ConvertTo-DeploymentTrailingSlash ([string]$overrides.SiteUrl)

        $app['SiteUrlOptimized'] = $newSiteUrl
        $app['SiteUrlUnoptimized'] = $newSiteUrl

        $manifestExtensions = Get-DeploymentValue $pluginConfig 'ManifestExtensions' $null
        if ($manifestExtensions -is [System.Collections.IDictionary]) {
            $manifestId = $newSiteUrl.TrimEnd('/')
            $manifestExtensions['IdOptimized'] = $manifestId
            $manifestExtensions['IdUnoptimized'] = $manifestId
        }

        if ($oldSiteUrls.Count -gt 0) {
            $newTrimmed = $newSiteUrl.TrimEnd('/')
            foreach ($oembed in @(Get-DeploymentValue $pluginConfig 'OEmbed' @())) {
                if (-not ($oembed -is [System.Collections.IDictionary])) { continue }
                foreach ($propertyName in @('Endpoint', 'EmbedUrl', 'AuthorUrl', 'ProviderUrl', 'ThumbnailUrl')) {
                    $value = [string](Get-DeploymentValue $oembed $propertyName '')
                    if ([string]::IsNullOrWhiteSpace($value)) { continue }
                    foreach ($oldSiteUrl in $oldSiteUrls) {
                        $oldTrimmed = $oldSiteUrl.TrimEnd('/')
                        if ($value -ieq $oldTrimmed) {
                            $oembed[$propertyName] = $newTrimmed
                            break
                        }
                        if ($value.StartsWith($oldTrimmed + '/', [System.StringComparison]::OrdinalIgnoreCase)) {
                            $oembed[$propertyName] = $newTrimmed + $value.Substring($oldTrimmed.Length)
                            break
                        }
                    }
                }
            }
        }
    }

    if ($null -ne $overrides.RobotsIndex -or $null -ne $overrides.RobotsFollow) {
        $robots = Get-DeploymentValue $app 'Robots' $null
        if (-not ($robots -is [System.Collections.IDictionary])) {
            $robots = [ordered]@{}
            $app['Robots'] = $robots
        }
        if ($null -ne $overrides.RobotsIndex) { $robots['Index'] = [bool]$overrides.RobotsIndex }
        if ($null -ne $overrides.RobotsFollow) { $robots['Follow'] = [bool]$overrides.RobotsFollow }
    }

    if ($null -ne $overrides.VirtualDir) { $app['VirtualDir'] = [string]$overrides.VirtualDir }

    if ($null -ne $overrides.ServiceWorkerScope) {
        $serviceWorker = Get-DeploymentValue $pluginConfig 'ServiceWorker' $null
        if (-not ($serviceWorker -is [System.Collections.IDictionary])) {
            $serviceWorker = [ordered]@{}
            $pluginConfig['ServiceWorker'] = $serviceWorker
        }
        $serviceWorker['Scope'] = [string]$overrides.ServiceWorkerScope
    }

    if ($overrides.HasAssociatedWebAppsOpt) {
        $pluginConfig['AssociatedWebAppsOptimized'] = @($overrides.AssociatedWebAppsOptimized)
    }
    if ($overrides.HasAssociatedWebAppsUnOpt) {
        $pluginConfig['AssociatedWebAppsUnoptimized'] = @($overrides.AssociatedWebAppsUnoptimized)
    }

    $webServer = Get-DeploymentValue $pluginConfig 'WebServer' $null
    if ($webServer -is [System.Collections.IDictionary]) {
        if ($null -ne $overrides.EnableHttpsRedirect) { $webServer['EnableHttpsRedirect'] = [bool]$overrides.EnableHttpsRedirect }
        if ($null -ne $overrides.WwwRedirect) { $webServer['WwwRedirect'] = [bool]$overrides.WwwRedirect }
        if ($overrides.HasProxyEndpoints) {
            $webServer['ReverseProxyEndpoints'] = @($overrides.ProxyEndpoints | ForEach-Object {
                    [ordered]@{
                        Path      = [string](Get-DeploymentValue $_ 'Path' '')
                        TargetUrl = [string](Get-DeploymentValue $_ 'TargetUrl' '')
                    }
                })
        }
    }

    if ($overrides.HasShortcuts) {
        $app['Shortcuts'] = @($overrides.Shortcuts | ForEach-Object {
                [ordered]@{
                    Url         = [string](Get-DeploymentValue $_ 'Url' '')
                    Name        = [string](Get-DeploymentValue $_ 'Name' '')
                    Description = [string](Get-DeploymentValue $_ 'Description' '')
                }
            })
    }

    $origins = @($overrides.CspOrigins)
    if (-not [string]::IsNullOrWhiteSpace([string]$overrides.CspOptimized)) {
        $app['ContentSecurityPolicyOptimized'] = [string]$overrides.CspOptimized
    }
    elseif ($origins.Count -gt 0) {
        $app['ContentSecurityPolicyOptimized'] = Merge-CspOrigins -Csp ([string](Get-DeploymentValue $app 'ContentSecurityPolicyOptimized' '')) -Origins $origins
    }
    if (-not [string]::IsNullOrWhiteSpace([string]$overrides.CspUnoptimized)) {
        $app['ContentSecurityPolicyUnoptimized'] = [string]$overrides.CspUnoptimized
    }
    elseif ($origins.Count -gt 0) {
        $app['ContentSecurityPolicyUnoptimized'] = Merge-CspOrigins -Csp ([string](Get-DeploymentValue $app 'ContentSecurityPolicyUnoptimized' '')) -Origins $origins
    }

    return $true
}

function Write-DeploymentProjectConfigurations {
    param(
        [Parameter(Mandatory)][string]$WorkspaceRoot,
        [string[]]$Projects = @('*'),
        [string]$ProfileName = '',
        $ProfileData = $null,
        [switch]$Optimized,
        [switch]$NonInteractive
    )

    $projectsRoot = Join-Path $WorkspaceRoot 'projects'
    if (-not (Test-Path -LiteralPath $projectsRoot -PathType Container)) { return }

    foreach ($projectDirectory in @(Get-ChildItem -LiteralPath $projectsRoot -Directory)) {
        $projectName = $projectDirectory.Name
        $selected = $false
        foreach ($pattern in @($Projects)) {
            if ($projectName -like $pattern) { $selected = $true; break }
        }
        if (-not $selected) { continue }

        $projectRoot = $projectDirectory.FullName
        $defaultPwaPath = Get-DeploymentDefaultPwaConfigurationPath -ProjectRoot $projectRoot
        if (Test-Path -LiteralPath $defaultPwaPath -PathType Leaf) {
            $workingPwaPath = Join-Path $projectRoot '.PWA-configuration.json'
            $configuration = Get-Content -LiteralPath $defaultPwaPath -Raw | ConvertFrom-Json -AsHashtable -Depth 100
            if (-not [string]::IsNullOrWhiteSpace($ProfileName) -and $null -ne $ProfileData) {
                [void](Merge-DeploymentPwaConfiguration `
                        -Configuration $configuration `
                        -ProfileName $ProfileName `
                        -ProfileData $ProfileData `
                        -Optimized:$Optimized `
                        -ProjectRoot $projectRoot `
                        -PwaConfigurationPath $defaultPwaPath)
            }
            $json = $configuration | ConvertTo-Json -Depth 100
            [System.IO.File]::WriteAllText($workingPwaPath, $json + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
        }

        $defaultRegistryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $projectRoot
        if (Test-Path -LiteralPath $defaultRegistryPath -PathType Leaf) {
            $registryProfileData = if (-not [string]::IsNullOrWhiteSpace($ProfileName)) { $ProfileData } else { $null }
            $registryProfileName = if (-not [string]::IsNullOrWhiteSpace($ProfileName)) { $ProfileName } else { '' }
            $null = Write-RepeatersRuntimeConfig `
                -ProjectRoot $projectRoot `
                -OutDir $projectRoot `
                -ProfileData $registryProfileData `
                -ProfileName $registryProfileName `
                -NonInteractive:$NonInteractive
        }
    }
}

# ---------------------------------------------------------------------------
# Transports
# ---------------------------------------------------------------------------

function Invoke-DeploymentTransport {
    param(
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$SourcePath,
        [Parameter(Mandatory)][string]$ProjectName,
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$Optimized,
        [switch]$NonInteractive,
        [bool]$DefaultMirror = $false
    )

    $transport = [string](Get-DeploymentValue $DeploySettings 'Transport' 'None')
    if ([string]::IsNullOrWhiteSpace($transport)) { $transport = 'None' }
    $mirror = [bool](Get-DeploymentValue $DeploySettings 'Mirror' $DefaultMirror)
    Write-DeploymentVerbose ("{0}: profile '{1}', transport {2}, mirror={3}, source {4}" -f $ProjectName, $ProfileName, $transport, $mirror, $SourcePath)

    switch ($transport.ToLowerInvariant()) {
        'none' {
            Write-Information ("Deployment profile '{0}': transport None; skipped deployment for {1}." -f $ProfileName, $ProjectName)
            return
        }
        'local' {
            Invoke-DeploymentLocalTransport -DeploySettings $DeploySettings -SourcePath $SourcePath -ProjectName $ProjectName -ProfileName $ProfileName -Mirror:$mirror
            return
        }
        'sftp' {
            Invoke-DeploymentSftpTransport -DeploySettings $DeploySettings -SourcePath $SourcePath -ProjectName $ProjectName -ProfileName $ProfileName -Mirror:$mirror -NonInteractive:$NonInteractive
            return
        }
        'openssh' {
            Invoke-DeploymentOpenSshTransport -DeploySettings $DeploySettings -SourcePath $SourcePath -ProjectName $ProjectName -ProfileName $ProfileName -Mirror:$mirror
            return
        }
        'custom' {
            Invoke-DeploymentCustomTransport -DeploySettings $DeploySettings -SourcePath $SourcePath -ProjectName $ProjectName -ProfileName $ProfileName -Optimized:$Optimized -Mirror:$mirror
            return
        }
        default {
            throw ("Deployment profile '{0}': unsupported transport '{1}' for {2}." -f $ProfileName, $transport, $ProjectName)
        }
    }
}

function Test-DeploymentPathMatch {
    param([string]$RelativePath, [string]$Pattern)

    if ([string]::IsNullOrWhiteSpace($Pattern)) { return $false }
    $normalized = $RelativePath.Replace('\', '/')
    $normalizedPattern = $Pattern.Replace('\', '/')
    if ($normalized -like $normalizedPattern) { return $true }
    $name = [System.IO.Path]::GetFileName($RelativePath)
    return $name -like $normalizedPattern
}

function Test-DeploymentPathPreserved {
    param([string]$RelativePath, [string[]]$Patterns)

    foreach ($pattern in $Patterns) {
        if (Test-DeploymentPathMatch -RelativePath $RelativePath -Pattern $pattern) { return $true }
    }
    return $false
}

function Get-DeploymentFiles {
    param(
        [Parameter(Mandatory)][string]$SourcePath,
        [string[]]$Exclude = @()
    )

    $root = [System.IO.Path]::GetFullPath($SourcePath)
    $files = [System.Collections.Generic.List[object]]::new()
    foreach ($file in [System.IO.Directory]::EnumerateFiles($root, '*', [System.IO.SearchOption]::AllDirectories)) {
        $relative = [System.IO.Path]::GetRelativePath($root, $file).Replace('\', '/')
        $excluded = $false
        foreach ($pattern in $Exclude) {
            if (-not [string]::IsNullOrWhiteSpace($pattern) -and (Test-DeploymentPathMatch $relative $pattern)) {
                $excluded = $true
                break
            }
        }
        if ($excluded) { continue }
        $files.Add([PSCustomObject]@{
            LocalPath    = $file
            RelativePath = $relative
            Directory    = [System.IO.Path]::GetDirectoryName($relative).Replace('\', '/')
        })
    }
    return @($files.ToArray())
}

function Get-DeploymentOrderedFiles {
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][object[]]$Files
    )

    $serviceWorkerFiles = @($Files | Where-Object { [string]$_.RelativePath -ieq 'serviceworker.js' })
    $otherFiles = @($Files | Where-Object { [string]$_.RelativePath -ine 'serviceworker.js' } | Sort-Object { [string]$_.RelativePath })
    return @($otherFiles + $serviceWorkerFiles)
}

function Invoke-DeploymentLocalTransport {
    param(
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$SourcePath,
        [Parameter(Mandatory)][string]$ProjectName,
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$Mirror
    )

    $localPath = [string](Get-DeploymentValue $DeploySettings 'LocalPath' '')
    if ([string]::IsNullOrWhiteSpace($localPath)) {
        throw ("Deployment profile '{0}': Local transport requires LocalPath for {1}." -f $ProfileName, $ProjectName)
    }
    if (-not [System.IO.Path]::IsPathRooted($localPath)) {
        $localPath = Join-Path $script:SolutionRoot $localPath
    }
    $destination = [System.IO.Path]::GetFullPath($localPath)

    $exclude = @(Get-DeploymentValue $DeploySettings 'Exclude' @())
    $preserve = @(Get-DeploymentValue $DeploySettings 'Preserve' @())
    $mirror = $Mirror.IsPresent

    if (-not (Test-Path -LiteralPath $destination)) {
        [void][System.IO.Directory]::CreateDirectory($destination)
    }

    $files = @(Get-DeploymentOrderedFiles -Files @(Get-DeploymentFiles -SourcePath $SourcePath -Exclude $exclude))
    foreach ($file in $files) {
        $target = Join-Path $destination ($file.RelativePath.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
        if ($preserve.Count -gt 0) {
            $isPreserved = $false
            foreach ($pattern in $preserve) {
                if (Test-DeploymentPathMatch $file.RelativePath $pattern) { $isPreserved = $true; break }
            }
            if ($isPreserved -and (Test-Path -LiteralPath $target)) {
                Write-Information ("Preserved existing file: {0}" -f $file.RelativePath)
                continue
            }
        }
        $targetDirectory = Split-Path -Parent $target
        if (-not (Test-Path -LiteralPath $targetDirectory)) {
            [void][System.IO.Directory]::CreateDirectory($targetDirectory)
        }
        Copy-Item -LiteralPath $file.LocalPath -Destination $target -Force
    }

    if ($mirror) {
        $seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($file in $files) { [void]$seen.Add($file.RelativePath) }
        foreach ($existing in [System.IO.Directory]::EnumerateFiles($destination, '*', [System.IO.SearchOption]::AllDirectories)) {
            $relative = [System.IO.Path]::GetRelativePath($destination, $existing).Replace('\', '/')
            if ($seen.Contains($relative)) { continue }
            if (Test-DeploymentPathPreserved -RelativePath $relative -Patterns $preserve) { continue }
            Remove-Item -LiteralPath $existing -Force
        }
        foreach ($directory in @(Get-ChildItem -LiteralPath $destination -Directory -Recurse -Force | Sort-Object { $_.FullName.Length } -Descending)) {
            if (@(Get-ChildItem -LiteralPath $directory.FullName -Force).Count -eq 0) {
                Remove-Item -LiteralPath $directory.FullName -Force
            }
        }
    }

    Write-Information ("Deployed {0} to local path {1} ({2} files)." -f $ProjectName, $destination, $files.Count)
    Write-DeploymentVerbose ("Local {0}: deployed {1} file(s) to {2} (mirror={3})" -f $ProjectName, $files.Count, $destination, $mirror.IsPresent)
}

function Invoke-DeploymentSftpTransport {
    param(
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$SourcePath,
        [Parameter(Mandatory)][string]$ProjectName,
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$Mirror,
        [switch]$NonInteractive
    )

    $server = [string](Get-DeploymentValue $DeploySettings 'Server' '')
    $userName = [string](Get-DeploymentValue $DeploySettings 'UserName' '')
    $remotePath = [string](Get-DeploymentValue $DeploySettings 'RemotePath' '')
    $port = [int](Get-DeploymentValue $DeploySettings 'Port' 22)

    if ([string]::IsNullOrWhiteSpace($server) -or [string]::IsNullOrWhiteSpace($userName) -or [string]::IsNullOrWhiteSpace($remotePath)) {
        throw ("Deployment profile '{0}': Sftp transport requires Server, UserName, and RemotePath for {1}." -f $ProfileName, $ProjectName)
    }

    $passwordSecret = [string](Get-DeploymentValue $DeploySettings 'PasswordSecret' '')
    if ([string]::IsNullOrWhiteSpace($passwordSecret)) {
        $passwordSecret = Get-DeploymentDefaultSecretName -ProfileName $ProfileName
    }
    $password = Get-DeploymentSecret -SecretName $passwordSecret -NonInteractive:$NonInteractive
    $credential = [System.Management.Automation.PSCredential]::new($userName, $password)

    if (-not (Get-Module -ListAvailable -Name Posh-SSH)) {
        Write-Information 'Installing Posh-SSH module...'
        $null = Install-Module -Name Posh-SSH -Scope CurrentUser -Force -AllowClobber
    }
    Import-Module Posh-SSH -ErrorAction Stop

    $exclude = @(Get-DeploymentValue $DeploySettings 'Exclude' @())
    $preserve = @(Get-DeploymentValue $DeploySettings 'Preserve' @())
    $normalizedRemoteRoot = $remotePath.TrimEnd('/')
    $files = @(Get-DeploymentOrderedFiles -Files @(Get-DeploymentFiles -SourcePath $SourcePath -Exclude $exclude))
    Write-DeploymentVerbose ("Sftp {0}: {1}@{2}:{3} -> {4} ({5} files)" -f $ProjectName, $userName, $server, $port, $normalizedRemoteRoot, $files.Count)

    $sshSession = $null
    $sftpSession = $null
    try {
        $sshSession = New-SSHSession -ComputerName $server -Credential $credential -Port $port -AcceptKey -ErrorAction Stop
        $sftpSession = New-SFTPSession -ComputerName $server -Credential $credential -Port $port -AcceptKey -ErrorAction Stop

        $directories = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        [void]$directories.Add($normalizedRemoteRoot)
        foreach ($file in $files) {
            $directory = if ([string]::IsNullOrWhiteSpace($file.Directory)) { $normalizedRemoteRoot } else { $normalizedRemoteRoot + '/' + $file.Directory }
            [void]$directories.Add($directory)
        }
        $mkdirCommand = ($directories | ForEach-Object { "mkdir -p '" + $_.Replace("'", "'\''") + "'" }) -join ' && '
        $mkdirResult = Invoke-SSHCommand -SessionId $sshSession.SessionId -Command $mkdirCommand -TimeOut 120
        if ($mkdirResult.ExitStatus -ne 0) {
            throw ("Remote directory creation failed: {0}" -f $mkdirResult.Error)
        }

        foreach ($file in $files) {
            $remoteFile = $normalizedRemoteRoot + '/' + $file.RelativePath
            $remoteDirectory = Split-Path -Parent $remoteFile
            $remoteDirectory = $remoteDirectory.Replace('\', '/')
            $isPreserved = $false
            foreach ($pattern in $preserve) {
                if (Test-DeploymentPathMatch $file.RelativePath $pattern) { $isPreserved = $true; break }
            }
            if ($isPreserved -and (Test-SFTPPath -SessionId $sftpSession.SessionId -Path $remoteFile)) {
                Write-Information ("Preserved existing file: {0}" -f $file.RelativePath)
                continue
            }
            $null = Set-SFTPItem -SessionId $sftpSession.SessionId -Path $file.LocalPath -Destination $remoteDirectory -Force -ErrorAction Stop
        }

        if ($Mirror.IsPresent) {
            $desired = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
            foreach ($file in $files) { [void]$desired.Add($file.RelativePath) }
            $prefix = if ($normalizedRemoteRoot -eq '') { '/' } else { $normalizedRemoteRoot + '/' }
            $findCommand = 'find ' + (ConvertTo-DeploymentShellQuoted $normalizedRemoteRoot) + ' -type f 2>/dev/null'
            $findResult = Invoke-SSHCommand -SessionId $sshSession.SessionId -Command $findCommand -TimeOut 120
            if ($findResult.ExitStatus -ne 0) {
                throw ("Remote file listing failed: {0}" -f $findResult.Error)
            }
            $removed = 0
            foreach ($line in @($findResult.Output)) {
                $remoteFile = ([string]$line).Trim()
                if ([string]::IsNullOrWhiteSpace($remoteFile)) { continue }
                if (-not $remoteFile.StartsWith($prefix, [StringComparison]::Ordinal)) { continue }
                $relative = $remoteFile.Substring($prefix.Length).Replace('\', '/')
                if ($desired.Contains($relative)) { continue }
                if (Test-DeploymentPathPreserved -RelativePath $relative -Patterns $preserve) { continue }
                $null = Remove-SFTPItem -SessionId $sftpSession.SessionId -Path $remoteFile -Force -ErrorAction Stop
                $removed++
            }
            $cleanupCommand = 'find ' + (ConvertTo-DeploymentShellQuoted $normalizedRemoteRoot) + ' -mindepth 1 -depth -type d -empty -delete 2>/dev/null'
            [void](Invoke-SSHCommand -SessionId $sshSession.SessionId -Command $cleanupCommand -TimeOut 120)
            if ($removed -gt 0) {
                Write-Information ("Removed {0} stale remote file(s) under {1}." -f $removed, $normalizedRemoteRoot)
            }
        }

        Write-Information ("Deployed {0} to {1}:{2} ({3} files)." -f $ProjectName, $server, $normalizedRemoteRoot, $files.Count)
        Write-DeploymentVerbose ("Sftp {0}: deployed {1} file(s) to {2}:{3}" -f $ProjectName, $files.Count, $server, $normalizedRemoteRoot)
    }
    finally {
        if ($null -ne $sftpSession) { Remove-SFTPSession -SessionId $sftpSession.SessionId -ErrorAction SilentlyContinue | Out-Null }
        if ($null -ne $sshSession) { Remove-SSHSession -SessionId $sshSession.SessionId -ErrorAction SilentlyContinue | Out-Null }
    }
}

function Resolve-DeploymentUserPath {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path)) { return '' }
    $expanded = [Environment]::ExpandEnvironmentVariables($Path.Trim())
    if ($expanded -eq '~') {
        $expanded = $HOME
    }
    elseif ($expanded.StartsWith('~/') -or $expanded.StartsWith('~\')) {
        $expanded = Join-Path $HOME $expanded.Substring(2)
    }
    return [System.IO.Path]::GetFullPath($expanded)
}

function ConvertTo-DeploymentShellQuoted {
    param([string]$Value)

    return "'" + ([string]$Value).Replace("'", "'\''") + "'"
}

function Test-DeploymentWindowsRemotePath {
    param([Parameter(Mandatory)][string]$RemotePath)

    $value = [string]$RemotePath
    return ($value -match '^[A-Za-z]:([\\/]|$)') -or ($value -match '^\\\\')
}

function Join-DeploymentRemotePath {
    param(
        [Parameter(Mandatory)][string]$Root,
        [AllowEmptyString()][string]$RelativePath = '',
        [switch]$Windows
    )

    if ([string]::IsNullOrEmpty($RelativePath)) { return $Root }
    $relative = if ($Windows) { $RelativePath.Replace('/', '\') } else { $RelativePath.Replace('\', '/') }
    if ($Windows) {
        if ($Root.EndsWith('\')) { return $Root + $relative }
        return $Root + '\' + $relative
    }
    if ($Root -eq '/') { return '/' + $relative.TrimStart('/') }
    if ($Root.EndsWith('/')) { return $Root + $relative.TrimStart('/') }
    return $Root + '/' + $relative
}

function ConvertTo-DeploymentPowerShellSingleQuoted {
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Value)

    return "'" + ([string]$Value).Replace("'", "''") + "'"
}

function Invoke-DeploymentWindowsRemotePowerShell {
    param(
        [Parameter(Mandatory)][string]$SshPath,
        [Parameter(Mandatory)][string[]]$SshArgs,
        [Parameter(Mandatory)][string]$Script,
        [string]$FailureMessage = 'Remote PowerShell command failed',
        [switch]$ReturnExitCode
    )

    $wrapped = "`$ErrorActionPreference = 'Stop'`ntry {`n$Script`n} catch { [Console]::Error.WriteLine(`$_.Exception.Message); exit 1 }"
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($wrapped))
    $remoteCommand = 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ' + $encoded
    $output = & $SshPath @SshArgs $remoteCommand 2>&1
    $lines = @($output | ForEach-Object { [string]$_ })
    if ($ReturnExitCode) {
        return [PSCustomObject]@{ ExitCode = $LASTEXITCODE; Output = $lines }
    }
    if ($LASTEXITCODE -ne 0) {
        $details = ($lines -join ' ').Trim()
        throw ("{0}: {1}" -f $FailureMessage, $details)
    }
    return $lines
}

function Initialize-DeploymentWindowsRemoteDirectories {
    param(
        [Parameter(Mandatory)][string]$SshPath,
        [Parameter(Mandatory)][string[]]$SshArgs,
        [Parameter(Mandatory)][AllowEmptyCollection()][string[]]$Directories
    )

    $batch = [System.Collections.Generic.List[string]]::new()
    $batchCharacters = 0
    foreach ($directory in $Directories) {
        $quoted = ConvertTo-DeploymentPowerShellSingleQuoted $directory
        if ($batch.Count -gt 0 -and ($batchCharacters + $quoted.Length) -gt 1400) {
            $script = '@(' + ($batch -join ',') + ') | ForEach-Object { [void][System.IO.Directory]::CreateDirectory($_) }'
            Invoke-DeploymentWindowsRemotePowerShell -SshPath $SshPath -SshArgs $SshArgs -Script $script -FailureMessage 'Remote directory creation failed' | Out-Null
            $batch.Clear()
            $batchCharacters = 0
        }
        $batch.Add($quoted)
        $batchCharacters += $quoted.Length + 1
    }
    if ($batch.Count -gt 0) {
        $script = '@(' + ($batch -join ',') + ') | ForEach-Object { [void][System.IO.Directory]::CreateDirectory($_) }'
        Invoke-DeploymentWindowsRemotePowerShell -SshPath $SshPath -SshArgs $SshArgs -Script $script -FailureMessage 'Remote directory creation failed' | Out-Null
    }
}

function Invoke-DeploymentSftpBatch {
    param(
        [Parameter(Mandatory)][string]$SftpPath,
        [Parameter(Mandatory)][string[]]$SftpArgs,
        [Parameter(Mandatory)][string]$Target,
        [Parameter(Mandatory)][AllowEmptyCollection()][string[]]$Lines,
        [string]$FailureMessage = 'SFTP command failed'
    )

    if ($Lines.Count -eq 0) { return }
    $batchPath = Join-Path ([System.IO.Path]::GetTempPath()) ('repeaters-sftp-' + [guid]::NewGuid().ToString('N') + '.txt')
    try {
        [System.IO.File]::WriteAllText($batchPath, ($Lines -join "`n") + "`n", [System.Text.UTF8Encoding]::new($false))
        $output = & $SftpPath @SftpArgs -b $batchPath $Target 2>&1
        if ($LASTEXITCODE -ne 0) {
            $details = (@($output | ForEach-Object { [string]$_ }) -join ' ').Trim()
            throw ("{0}: {1}" -f $FailureMessage, $details)
        }
    }
    finally {
        if (Test-Path -LiteralPath $batchPath) { Remove-Item -LiteralPath $batchPath -Force }
    }
}

function Get-DeploymentOpenSshClient {
    param([Parameter(Mandatory)][string]$Name)

    $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) {
        throw ("OpenSSH client '{0}' was not found on PATH." -f $Name)
    }
    return $command.Path
}

function Invoke-DeploymentOpenSshFileUpload {
    param(
        [Parameter(Mandatory)][string]$ProfileName,
        [Parameter(Mandatory)][string]$ProjectName,
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$LocalRoot,
        [Parameter(Mandatory)][AllowEmptyCollection()][object[]]$Files,
        [string[]]$Preserve = @(),
        [switch]$Mirror,
        [string[]]$PostCommands = @(),
        [string]$RestartServiceCommand = ''
    )

    $server = [string](Get-DeploymentValue $DeploySettings 'Server' '')
    $userName = [string](Get-DeploymentValue $DeploySettings 'UserName' '')
    $remotePath = [string](Get-DeploymentValue $DeploySettings 'RemotePath' '')
    $port = [int](Get-DeploymentValue $DeploySettings 'Port' 22)

    if ([string]::IsNullOrWhiteSpace($server) -or [string]::IsNullOrWhiteSpace($userName) -or [string]::IsNullOrWhiteSpace($remotePath)) {
        throw ("Deployment profile '{0}': OpenSsh transport requires Server, UserName, and RemotePath for {1}." -f $ProfileName, $ProjectName)
    }

    $ssh = Get-DeploymentOpenSshClient -Name 'ssh'
    $sftp = Get-DeploymentOpenSshClient -Name 'sftp'

    $identityFile = Resolve-DeploymentUserPath -Path ([string](Get-DeploymentValue $DeploySettings 'IdentityFile' ''))
    if (-not [string]::IsNullOrWhiteSpace($identityFile) -and -not (Test-Path -LiteralPath $identityFile -PathType Leaf)) {
        throw ("Deployment profile '{0}': identity file not found: {1}" -f $ProfileName, $identityFile)
    }

    $isWindowsRemote = Test-DeploymentWindowsRemotePath -RemotePath $remotePath
    if ($isWindowsRemote) {
        $remoteRoot = $remotePath.Replace('/', '\').TrimEnd('\')
        if ([string]::IsNullOrEmpty($remoteRoot)) { $remoteRoot = '\' }
    }
    else {
        $remoteRoot = $remotePath.TrimEnd('/')
        if ([string]::IsNullOrEmpty($remoteRoot)) { $remoteRoot = '/' }
    }
    $target = "{0}@{1}" -f $userName, $server
    Write-DeploymentVerbose ("OpenSsh {0}: {1}:{2}{3} -> {4} ({5} files)" -f $ProjectName, $target, $port, $(if ($isWindowsRemote) { ' [Windows remote]' } else { '' }), $remoteRoot, $Files.Count)

    $commonArgs = @('-o', 'BatchMode=yes')
    if (-not [string]::IsNullOrWhiteSpace($identityFile)) { $commonArgs += @('-i', $identityFile) }
    $sshArgs = @($commonArgs + @('-p', [string]$port, $target))
    $sftpArgs = @($commonArgs + @('-P', [string]$port))

    $pathComparer = if ($isWindowsRemote) { [StringComparer]::OrdinalIgnoreCase } else { [StringComparer]::Ordinal }
    $skipped = [System.Collections.Generic.HashSet[string]]::new($pathComparer)
    foreach ($file in $Files) {
        if (-not (Test-DeploymentPathPreserved -RelativePath $file.RelativePath -Patterns $Preserve)) { continue }
        $remoteFile = Join-DeploymentRemotePath -Root $remoteRoot -RelativePath $file.RelativePath -Windows:$isWindowsRemote
        $exists = $false
        if ($isWindowsRemote) {
            $quoted = ConvertTo-DeploymentPowerShellSingleQuoted $remoteFile
            $check = Invoke-DeploymentWindowsRemotePowerShell `
                -SshPath $ssh `
                -SshArgs $sshArgs `
                -Script ("if (Test-Path -LiteralPath $quoted) { exit 0 } else { exit 2 }") `
                -FailureMessage 'Remote file check failed' `
                -ReturnExitCode
            if ($check.ExitCode -notin @(0, 2)) {
                throw ("Remote file check failed: {0}" -f (($check.Output -join ' ').Trim()))
            }
            $exists = $check.ExitCode -eq 0
        }
        else {
            $checkCommand = "test -e " + (ConvertTo-DeploymentShellQuoted $remoteFile)
            $null = & $ssh @sshArgs $checkCommand 2>$null
            $exists = $LASTEXITCODE -eq 0
        }
        if ($exists) {
            Write-Information ("Preserved existing file: {0}" -f $file.RelativePath)
            [void]$skipped.Add($file.RelativePath)
        }
    }

    $uploadFiles = @(Get-DeploymentOrderedFiles -Files @($Files | Where-Object { -not $skipped.Contains($_.RelativePath) }))
    Write-DeploymentVerbose ("OpenSsh {0}: uploading {1} file(s), preserving {2} existing file(s)" -f $ProjectName, $uploadFiles.Count, $skipped.Count)
    if ($uploadFiles.Count -gt 0) {
        $directories = [System.Collections.Generic.HashSet[string]]::new($pathComparer)
        [void]$directories.Add($remoteRoot)
        foreach ($file in $uploadFiles) {
            $directory = Join-DeploymentRemotePath -Root $remoteRoot -RelativePath ([string]$file.Directory) -Windows:$isWindowsRemote
            [void]$directories.Add($directory)
        }
        if ($isWindowsRemote) {
            Initialize-DeploymentWindowsRemoteDirectories -SshPath $ssh -SshArgs $sshArgs -Directories @($directories)
        }
        else {
            $mkdirCommand = 'mkdir -p ' + (($directories | ForEach-Object { ConvertTo-DeploymentShellQuoted $_ }) -join ' ')
            $mkdirResult = & $ssh @sshArgs $mkdirCommand 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw ("Remote directory creation failed: {0}" -f ($mkdirResult -join ' '))
            }
        }

        $localRoot = [System.IO.Path]::GetFullPath($LocalRoot)
        if (-not $isWindowsRemote) { $localRoot = $localRoot.Replace('\', '/') }
        $batchLines = [System.Collections.Generic.List[string]]::new()
        $batchLines.Add('lcd "' + $localRoot + '"')
        foreach ($file in $uploadFiles) {
            $remoteFile = Join-DeploymentRemotePath -Root $remoteRoot -RelativePath $file.RelativePath -Windows:$isWindowsRemote
            $batchLines.Add('put "' + $file.RelativePath + '" "' + $remoteFile + '"')
        }
        Invoke-DeploymentSftpBatch -SftpPath $sftp -SftpArgs $sftpArgs -Target $target -Lines @($batchLines.ToArray()) -FailureMessage 'SFTP upload failed'
        Write-DeploymentVerbose ("OpenSsh {0}: upload complete" -f $ProjectName)
    }

    if ($Mirror.IsPresent) {
        $desired = [System.Collections.Generic.HashSet[string]]::new($pathComparer)
        foreach ($file in $Files) { [void]$desired.Add($file.RelativePath) }
        $relativeFiles = [System.Collections.Generic.List[string]]::new()
        if ($isWindowsRemote) {
            $listScript = @'
$root = __ROOT__
if (Test-Path -LiteralPath $root) {
    $prefix = $root.TrimEnd('\') + '\'
    Get-ChildItem -LiteralPath $root -Recurse -File -Force -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.FullName.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            $_.FullName.Substring($prefix.Length).Replace('\', '/')
        }
    }
}
'@.Replace('__ROOT__', (ConvertTo-DeploymentPowerShellSingleQuoted $remoteRoot))
            $findOutput = Invoke-DeploymentWindowsRemotePowerShell -SshPath $ssh -SshArgs $sshArgs -Script $listScript -FailureMessage 'Remote file listing failed'
            foreach ($line in @($findOutput)) {
                $relative = ([string]$line).Trim().Replace('\', '/')
                if (-not [string]::IsNullOrWhiteSpace($relative)) { $relativeFiles.Add($relative) }
            }
        }
        else {
            $prefix = if ($remoteRoot -eq '/') { '/' } else { $remoteRoot + '/' }
            $findCommand = 'find ' + (ConvertTo-DeploymentShellQuoted $remoteRoot) + ' -type f 2>/dev/null'
            $findOutput = & $ssh @sshArgs $findCommand 2>$null
            if ($LASTEXITCODE -ne 0) {
                throw ("Remote file listing failed: {0}" -f ($findOutput -join ' '))
            }
            foreach ($line in @($findOutput)) {
                $remoteFile = ([string]$line).Trim()
                if ([string]::IsNullOrWhiteSpace($remoteFile)) { continue }
                if (-not $remoteFile.StartsWith($prefix, [StringComparison]::Ordinal)) { continue }
                $relative = $remoteFile.Substring($prefix.Length).Replace('\', '/')
                if (-not [string]::IsNullOrWhiteSpace($relative)) { $relativeFiles.Add($relative) }
            }
        }

        $stale = [System.Collections.Generic.List[string]]::new()
        foreach ($relative in $relativeFiles) {
            if ($desired.Contains($relative)) { continue }
            if (Test-DeploymentPathPreserved -RelativePath $relative -Patterns $Preserve) { continue }
            $stale.Add($relative)
        }
        if ($stale.Count -gt 0) {
            if ($isWindowsRemote) {
                for ($offset = 0; $offset -lt $stale.Count; $offset += 100) {
                    $chunk = $stale | Select-Object -Skip $offset -First 100 | ForEach-Object {
                        'rm "' + (Join-DeploymentRemotePath -Root $remoteRoot -RelativePath $_ -Windows) + '"'
                    }
                    Invoke-DeploymentSftpBatch -SftpPath $sftp -SftpArgs $sftpArgs -Target $target -Lines @($chunk) -FailureMessage 'Removing stale remote files failed'
                }
            }
            else {
                for ($offset = 0; $offset -lt $stale.Count; $offset += 50) {
                    $chunk = $stale | Select-Object -Skip $offset -First 50 | ForEach-Object {
                        ConvertTo-DeploymentShellQuoted (Join-DeploymentRemotePath -Root $remoteRoot -RelativePath $_)
                    }
                    $removeCommand = 'rm -f -- ' + ($chunk -join ' ')
                    $removeResult = & $ssh @sshArgs $removeCommand 2>&1
                    if ($LASTEXITCODE -ne 0) {
                        throw ("Removing stale remote files failed: {0}" -f ($removeResult -join ' '))
                    }
                }
            }
            Write-Information ("Removed {0} stale remote file(s) under {1}." -f $stale.Count, $remoteRoot)
            Write-DeploymentVerbose ("OpenSsh {0}: removed {1} stale remote file(s) under {2}" -f $ProjectName, $stale.Count, $remoteRoot)
        }

        if ($isWindowsRemote) {
            $cleanupScript = @'
$root = __ROOT__
if (Test-Path -LiteralPath $root) {
    Get-ChildItem -LiteralPath $root -Recurse -Directory -Force -ErrorAction SilentlyContinue |
        Sort-Object { $_.FullName.Length } -Descending |
        ForEach-Object {
            if (@(Get-ChildItem -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue).Count -eq 0) {
                Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
            }
        }
}
'@.Replace('__ROOT__', (ConvertTo-DeploymentPowerShellSingleQuoted $remoteRoot))
            Invoke-DeploymentWindowsRemotePowerShell -SshPath $ssh -SshArgs $sshArgs -Script $cleanupScript -FailureMessage 'Remote directory cleanup failed' | Out-Null
        }
        else {
            $cleanupCommand = 'find ' + (ConvertTo-DeploymentShellQuoted $remoteRoot) + ' -mindepth 1 -depth -type d -empty -delete 2>/dev/null'
            [void](& $ssh @sshArgs $cleanupCommand 2>$null)
        }
    }

    if ($PostCommands.Count -gt 0) {
        if ($isWindowsRemote) {
            Invoke-DeploymentWindowsRemotePowerShell -SshPath $ssh -SshArgs $sshArgs -Script ($PostCommands -join "`n") -FailureMessage 'Remote post-deploy step failed' | Out-Null
        }
        else {
            $postCommand = $PostCommands -join ' && '
            $postOutput = & $ssh @sshArgs $postCommand 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw ("Remote post-deploy step failed: {0}" -f ($postOutput -join ' '))
            }
        }
    }

    if (-not [string]::IsNullOrWhiteSpace($RestartServiceCommand)) {
        try {
            if ($isWindowsRemote) {
                Invoke-DeploymentWindowsRemotePowerShell -SshPath $ssh -SshArgs $sshArgs -Script $RestartServiceCommand -FailureMessage 'Service restart failed' | Out-Null
            }
            else {
                $restartOutput = & $ssh @sshArgs $RestartServiceCommand 2>&1
                if ($LASTEXITCODE -ne 0) { throw (($restartOutput -join ' ')) }
            }
            Write-Information ("Restarted service using: {0}" -f $RestartServiceCommand)
            Write-DeploymentVerbose ("OpenSsh {0}: restarted service using: {1}" -f $ProjectName, $RestartServiceCommand)
        }
        catch {
            Write-Warning ("Service restart failed (files are deployed): {0}" -f $_.Exception.Message)
        }
    }

    Write-Information ("Deployed {0} to {1}:{2} ({3} files)." -f $ProjectName, $server, $remoteRoot, $uploadFiles.Count)
    Write-DeploymentVerbose ("OpenSsh {0}: deployed {1} file(s) to {2}:{3}" -f $ProjectName, $uploadFiles.Count, $server, $remoteRoot)
}

function Invoke-DeploymentOpenSshTransport {
    param(
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$SourcePath,
        [Parameter(Mandatory)][string]$ProjectName,
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$Mirror
    )

    $exclude = @(Get-DeploymentValue $DeploySettings 'Exclude' @())
    $preserve = @(Get-DeploymentValue $DeploySettings 'Preserve' @())
    $files = @(Get-DeploymentFiles -SourcePath $SourcePath -Exclude $exclude)
    Invoke-DeploymentOpenSshFileUpload `
        -ProfileName $ProfileName `
        -ProjectName $ProjectName `
        -DeploySettings $DeploySettings `
        -LocalRoot $SourcePath `
        -Files $files `
        -Preserve $preserve `
        -Mirror:$Mirror
}

function Get-AprsServerDeploymentFiles {
    param([Parameter(Mandatory)][string]$ProjectRoot)

    $root = [System.IO.Path]::GetFullPath($ProjectRoot)
    $files = [System.Collections.Generic.List[object]]::new()
    foreach ($directoryName in @('src', 'bin', 'public', 'apache', 'systemd', 'config')) {
        $directoryPath = Join-Path $root $directoryName
        if (-not (Test-Path -LiteralPath $directoryPath -PathType Container)) { continue }
        foreach ($file in [System.IO.Directory]::EnumerateFiles($directoryPath, '*', [System.IO.SearchOption]::AllDirectories)) {
            $relative = [System.IO.Path]::GetRelativePath($root, $file).Replace('\', '/')
            if ($relative -ieq 'config/config.php') { continue }
            if ($relative -match '\.log$') { continue }
            $files.Add([PSCustomObject]@{
                    LocalPath    = $file
                    RelativePath = $relative
                    Directory    = [System.IO.Path]::GetDirectoryName($relative).Replace('\', '/')
                })
        }
    }
    foreach ($rootFileName in @('README.md', 'install-apache-php.sh')) {
        $rootFile = Join-Path $root $rootFileName
        if (Test-Path -LiteralPath $rootFile -PathType Leaf) {
            $files.Add([PSCustomObject]@{
                    LocalPath    = $rootFile
                    RelativePath = $rootFileName
                    Directory    = ''
                })
        }
    }
    return @($files.ToArray())
}

function Invoke-DeploymentAprsServerOpenSshTransport {
    param(
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$ProfileName
    )

    $root = [System.IO.Path]::GetFullPath($ProjectRoot)
    $remoteRoot = ([string](Get-DeploymentValue $DeploySettings 'RemotePath' '')).TrimEnd('/')
    if ([string]::IsNullOrEmpty($remoteRoot)) { $remoteRoot = '/' }
    $quotedRoot = ConvertTo-DeploymentShellQuoted $remoteRoot

    $files = @(Get-AprsServerDeploymentFiles -ProjectRoot $root)
    $postCommands = @(
        ("cd " + $quotedRoot + " && mkdir -p var"),
        ("cd " + $quotedRoot + " && if [ ! -f config/config.php ]; then cp config/config.sample.php config/config.php; fi"),
        ("cd " + $quotedRoot + " && sed -i -E 's#(r/52/05/300)[[:space:]]+-t/oimqstunw#\1#g; s#(r/12/-69/165)[[:space:]]+-t/oimqstunw#\1#g; s#ringBufferSize(.*)=>[[:space:]]*[0-9]+#ringBufferSize\1=> 500#g' config/config.php"),
        ("cd " + $quotedRoot + " && chmod +x bin/aprs-ingest.php install-apache-php.sh"),
        ("cd " + $quotedRoot + " && (chmod 640 config/config.php 2>/dev/null || true)")
    )

    Invoke-DeploymentOpenSshFileUpload `
        -ProfileName $ProfileName `
        -ProjectName 'aprsserver' `
        -DeploySettings $DeploySettings `
        -LocalRoot $root `
        -Files $files `
        -Preserve @('config/banned*.json') `
        -PostCommands $postCommands `
        -RestartServiceCommand 'sudo -n systemctl restart genxdev-aprs-ingest'

    Write-Information ("Install Apache/PHP: sudo bash {0}/install-apache-php.sh --app-dir {0} --port 8099" -f $remoteRoot)
}

function Invoke-DeploymentCustomTransport {
    param(
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$SourcePath,
        [Parameter(Mandatory)][string]$ProjectName,
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$Optimized,
        [switch]$Mirror
    )

    $script = [string](Get-DeploymentValue $DeploySettings 'Script' '')
    if ([string]::IsNullOrWhiteSpace($script)) {
        throw ("Deployment profile '{0}': Custom transport requires Script for {1}." -f $ProfileName, $ProjectName)
    }
    if (-not [System.IO.Path]::IsPathRooted($script)) {
        $script = Join-Path $script:SolutionRoot $script
    }
    if (-not (Test-Path -LiteralPath $script -PathType Leaf)) {
        throw ("Deployment profile '{0}': custom deployment script not found: {1}" -f $ProfileName, $script)
    }

    $context = [PSCustomObject]@{
        ProfileName  = $ProfileName
        Project      = $ProjectName
        SourcePath   = [System.IO.Path]::GetFullPath($SourcePath)
        Optimized    = $Optimized.IsPresent
        Mirror       = $Mirror.IsPresent
        Settings     = $DeploySettings
        Arguments    = [string](Get-DeploymentValue $DeploySettings 'Arguments' '')
        SolutionRoot = $script:SolutionRoot
    }
    $null = & $script $context
}

# ---------------------------------------------------------------------------
# UI helpers
# ---------------------------------------------------------------------------

function ConvertTo-DeploymentMarkup {
    param([string]$Text)
    return ([string]$Text).Replace('[', '[[').Replace(']', ']]')
}

function ConvertFrom-DeploymentMarkup {
    param([string]$Text)
    return ([string]$Text).Replace('[[', '[').Replace(']]', ']')
}

function Write-DeploymentInfo {
    param(
        [Parameter(Mandatory)][string]$Text,
        [string]$Color = 'white'
    )

    GenXdev\Write-SpectreMarkupLine -Message ("[{0}]{1}[/]" -f $Color, (ConvertTo-DeploymentMarkup $Text))
}

function Write-DeploymentBullet {
    param(
        [Parameter(Mandatory)][string]$Label,
        [string]$Text = '',
        [string]$LabelColor = 'deepskyblue1',
        [string]$TextColor = 'white'
    )

    $message = "[{0}]  * [/][{1}]{2}[/]" -f $TextColor, $LabelColor, (ConvertTo-DeploymentMarkup $Label)
    if (-not [string]::IsNullOrWhiteSpace($Text)) {
        $message += "[{0}] - {1}[/]" -f $TextColor, (ConvertTo-DeploymentMarkup $Text)
    }
    GenXdev\Write-SpectreMarkupLine -Message $message
}

function Write-DeploymentSeparator {
    GenXdev\Write-SpectreMarkupLine -Message ('[grey]' + ('-' * 40) + '[/]')
}

function Write-DeploymentSecretPromptHeader {
    param(
        [Parameter(Mandatory)][string]$Warning,
        [Parameter(Mandatory)][string]$Instruction,
        [switch]$Plain
    )

    if ($Plain) {
        Microsoft.PowerShell.Utility\Write-Host (('-' * 40)) -ForegroundColor DarkGray
        Microsoft.PowerShell.Utility\Write-Host $Warning -ForegroundColor Yellow
        Microsoft.PowerShell.Utility\Write-Host ''
        Microsoft.PowerShell.Utility\Write-Host $Instruction
        return
    }

    Write-DeploymentSeparator
    Write-DeploymentInfo -Text $Warning -Color 'yellow'
    GenXdev\Write-SpectreLine
    Write-DeploymentInfo -Text $Instruction
}

function Set-DeploymentVerboseState {
    param($State)

    $script:DeploymentVerboseState = $State
}

function Write-DeploymentVerbose {
    param([Parameter(Mandatory)][string]$Text)

    if ($env:REPEATERS_DEPLOY_VERBOSE -ne '1') { return }
    $message = "VERBOSE: deploy: {0}" -f $Text
    if ($null -ne $script:DeploymentVerboseState) {
        $script:DeploymentVerboseState.WriteHost($message)
        return
    }
    Microsoft.PowerShell.Utility\Write-Host $message
}

function Write-DeploymentTransportOptionsHelp {
    param([switch]$IsAprsServer)

    Write-DeploymentInfo 'Choose how the build output is published:'
    if ($IsAprsServer) {
        Write-DeploymentBullet -Label 'None' -Text 'Build only; nothing is uploaded or deployed.'
        Write-DeploymentBullet -Label 'Sftp' -Text 'Uploads with Posh-SSH password authentication (stores the password encrypted locally). Limitation: does NOT use SSH config, ssh-agent, keys, or SSH certificates. Preserves config.php and banned lists; does not mirror.'
        Write-DeploymentBullet -Label 'OpenSsh' -Text 'Uploads with the system OpenSSH client (ssh/sftp). Uses SSH config, ssh-agent, keys, and SSH certificates; no password stored; IdentityFile optional. Does not mirror.'
        Write-DeploymentBullet -Label 'Custom' -Text 'Runs your own deployment script; you control copying/cleanup.'
        Write-DeploymentBullet -Label 'Restart' -Text 'APRS deployments (Sftp/OpenSsh) always restart genxdev-aprs-ingest after upload.' -LabelColor 'yellow'
    }
    else {
        Write-DeploymentBullet -Label 'None' -Text 'Build only; nothing is uploaded or deployed.'
        Write-DeploymentBullet -Label 'Local' -Text 'Copies the build output to a local or UNC folder (no remote authentication).'
        Write-DeploymentBullet -Label 'Sftp' -Text 'Uploads with Posh-SSH password authentication (stores the password encrypted locally). Limitation: does NOT use SSH config, ssh-agent, keys, or SSH certificates.'
        Write-DeploymentBullet -Label 'OpenSsh' -Text 'Uploads with the system OpenSSH client (ssh/sftp). Uses SSH config, ssh-agent, keys, and SSH certificates; no password stored; IdentityFile optional.'
        Write-DeploymentBullet -Label 'Custom' -Text 'Runs your own deployment script; you control copying/cleanup.'
        Write-DeploymentBullet -Label 'Mirror' -Text 'Local, Sftp, and OpenSsh mirror by default: new files are uploaded and stale files not in the build output are deleted (Preserve patterns are kept); no server-side script is needed.' -LabelColor 'yellow'
    }
    GenXdev\Write-SpectreLine
}

function Write-DeploymentHeader {
    param([string]$Title)

    GenXdev\Write-SpectreLine
    GenXdev\Write-SpectreMarkupLine -Message ("[bold deepskyblue1]{0}[/]" -f (ConvertTo-DeploymentMarkup $Title))
    GenXdev\Write-SpectreLine
}

function Read-DeploymentMenuChoice {
    param(
        [Parameter(Mandatory)][string]$Title,
        [Parameter(Mandatory)][string[]]$Choices,
        [string[]]$Highlighted = @(),
        [string]$BackLabel = '.. Back',
        [switch]$NoBack
    )

    Save-ActiveDeploymentDraft
    $prompt = [Spectre.Console.SelectionPrompt[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    $prompt.Title = ConvertTo-DeploymentMarkup -Text $Title
    $defaultChoice = $null
    foreach ($choice in $Choices) {
        $displayChoice = ConvertTo-DeploymentMarkup -Text $choice
        if ($null -eq $defaultChoice -and $Highlighted -contains $choice) {
            $defaultChoice = $displayChoice
        }
        $null = $prompt.AddChoice($displayChoice)
    }
    if (-not $NoBack) { $null = $prompt.AddChoice((ConvertTo-DeploymentMarkup -Text $BackLabel)) }
    $prompt.PageSize = [Math]::Max(10, $Choices.Count + 2)
    if ($null -ne $defaultChoice) { $prompt.DefaultValue = $defaultChoice }

    $chosen = GenXdev\Invoke-SpectrePrompt -Prompt $prompt
    if ($null -eq $chosen) { return $null }
    Write-DeploymentSeparator
    if ($chosen -is [string]) {
        if ($chosen.StartsWith('> ')) { $chosen = $chosen.Substring(2) }
        $chosen = ConvertFrom-DeploymentMarkup -Text $chosen
    }
    if ($chosen -eq $BackLabel) { return $null }
    return $chosen
}

function Read-DeploymentTextPrompt {
    param(
        [Parameter(Mandatory)][string]$Title,
        [string]$Default = '',
        [switch]$Secret,
        [switch]$Required,
        [switch]$AllowClear,
        [switch]$MaskDefault
    )

    $promptTitle = $Title
    if ($AllowClear) { $promptTitle += ' (enter - to clear)' }
    if (-not $Secret -and -not [string]::IsNullOrEmpty($Default)) {
        $displayDefault = if ($MaskDefault) { '(stored)' } else { $Default }
        $promptTitle = $promptTitle + ' [' + $displayDefault + ']'
    }

    Save-ActiveDeploymentDraft
    $promptTitle = ConvertTo-DeploymentMarkup -Text $promptTitle
    $prompt = [Spectre.Console.TextPrompt[string]]::new($promptTitle)
    $prompt.AllowEmpty = $true
    if ($Secret) { $prompt.IsSecret = $true }

    $value = GenXdev\Invoke-SpectrePrompt -Prompt $prompt
    if ($null -eq $value) { return $Default }
    Write-DeploymentSeparator
    if ($AllowClear -and $value -eq '-') { return '' }
    if ([string]::IsNullOrEmpty($value)) { return $Default }
    if ($Required -and [string]::IsNullOrWhiteSpace($value)) { return $Default }
    return [string]$value
}

function Read-DeploymentSiteUrlPrompt {
    param([string]$Default = '')

    Write-DeploymentInfo 'Public URL where the web app is hosted, used for canonical/Open Graph links, manifest, oEmbed, and security policy.'
    Write-DeploymentBullet -Label 'Example' -Text 'https://example.net/' -LabelColor 'yellow'
    while ($true) {
        $value = ConvertTo-DeploymentTrailingSlash (Read-DeploymentTextPrompt -Title 'Site URL (absolute)' -Default $Default)
        if (Test-DeploymentAbsoluteUrl -Value $value) { return $value }
        GenXdev\Write-SpectreMarkupLine -Message '[red]Site URL must be an absolute http(s) URL, e.g. https://example.net/.[/]'
        GenXdev\Write-SpectreLine
    }
}

function Read-DeploymentVirtualDirPrompt {
    param([string]$Default = '')

    Write-DeploymentInfo 'Subpath where the repeaters web app is served on the site.'
    Write-DeploymentBullet -Label 'Example' -Text '/applications/repeaters/' -LabelColor 'yellow'
    Write-DeploymentBullet -Label 'Root' -Text 'Leave empty for the site root /.' -LabelColor 'yellow'
    return (Read-DeploymentTextPrompt -Title 'Virtual directory / subpath' -Default $Default -AllowClear).Trim('/')
}

function Read-DeploymentServiceWorkerScopePrompt {
    param([string]$Default = '')

    Write-DeploymentInfo 'URL scope for the web app service worker (offline/PWA caching). Leave empty to derive it from the application root.'
    return Read-DeploymentTextPrompt -Title 'Service worker scope' -Default $Default -AllowClear
}

function Read-DeploymentConfirm {
    param(
        [Parameter(Mandatory)][string]$Title,
        [bool]$Default = $true
    )

    $choices = @('Yes', 'No')
    $highlight = if ($Default) { @('Yes') } else { @('No') }
    $choice = Read-DeploymentMenuChoice -Title $Title -Choices $choices -Highlighted $highlight -NoBack
    if ($null -eq $choice) { return $Default }
    return $choice -eq 'Yes'
}

function Split-DeploymentList {
    param([string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) { return @() }
    return @($Value -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
}

function Join-DeploymentList {
    param($Value)

    if ($null -eq $Value) { return '' }
    return (@($Value) -join ', ')
}

# ---------------------------------------------------------------------------
# Repeater manager UI
# ---------------------------------------------------------------------------

function Read-RuntimeEndpointOverrides {
    param([hashtable]$CurrentEndpoints)

    $result = [ordered]@{}
    Write-DeploymentInfo 'Endpoint overrides (leave empty to keep the registry value; "-" clears an optional endpoint)'
    foreach ($key in @((New-DefaultRepeaterEndpoints).Keys)) {
        $current = if ($null -ne $CurrentEndpoints -and $CurrentEndpoints.Contains($key)) { [string]$CurrentEndpoints[$key] } else { '' }
        $value = Read-DeploymentTextPrompt -Title ("  endpoint.{0}" -f $key) -Default $current
        if ($value -eq $current) { continue }
        if ($value -eq '-') { $result[$key] = '' }
        else { $result[$key] = $value }
    }
    return $result
}

function Invoke-RepeaterEntryEditor {
    param(
        [Parameter(Mandatory)][string]$RepeaterId,
        [Parameter(Mandatory)]$RepeatersSection,
        [Parameter(Mandatory)][hashtable]$TemplateEntries,
        [Parameter(Mandatory)][string]$RegistryPath,
        [switch]$NonInteractive
    )

    $entries = $RepeatersSection['Entries']
    if (-not (Test-DeploymentHasKey $entries $RepeaterId)) {
        $entries[$RepeaterId] = [ordered]@{ Enabled = $true }
    }
    $topology = $entries[$RepeaterId]

    while ($true) {
        $enabled = [bool](Get-DeploymentValue $topology 'Enabled' $true)
        $localApiProxyPrefix = [string](Get-DeploymentValue $topology 'LocalApiProxyPrefix' (Get-DeploymentValue $TemplateEntries[$RepeaterId] 'apiBase' ''))
        $upstream = [string](Get-DeploymentValue $topology 'UpstreamOrigin' '')
        $aprs = Get-DeploymentValue $topology 'AprsBaseUrl' $null
        $aprsLabel = if ($null -eq $aprs) { '(registry default)' } elseif ([string]::IsNullOrWhiteSpace([string]$aprs)) { '(disabled)' } else { [string]$aprs }

        $choices = @(
            ('Enabled: ' + $(if ($enabled) { 'Yes' } else { 'No' })),
            ('Local API proxy prefix: ' + $(if ([string]::IsNullOrWhiteSpace($localApiProxyPrefix)) { '(root)' } else { $localApiProxyPrefix })),
            ('Upstream origin: ' + $(if ([string]::IsNullOrWhiteSpace($upstream)) { '(not set)' } else { $upstream })),
            ('APRS base URL: ' + $aprsLabel),
            ('Default repeater: ' + $(if ([string](Get-DeploymentValue $RepeatersSection 'DefaultRepeaterId' '') -ieq $RepeaterId) { 'Yes' } else { 'No' })),
            'Configure endpoint overrides'
        )
        $extraChoices = @()
        $isExtra = -not $TemplateEntries.ContainsKey($RepeaterId)
        if ($isExtra) { $extraChoices += 'Remove deployment-only repeater' }
        else { $extraChoices += 'Remove from shared registry (tracked file)' }

        Write-DeploymentHeader ("Repeater: {0}" -f $RepeaterId)
        $choice = Read-DeploymentMenuChoice -Title 'Edit repeater' -Choices ($choices + $extraChoices)

        if ($null -eq $choice) {
            if ($enabled) {
                $currentDefault = [string](Get-DeploymentValue $RepeatersSection 'DefaultRepeaterId' '')
                if ([string]::IsNullOrWhiteSpace($currentDefault) -or $currentDefault -ieq $RepeaterId) {
                    # Keep default unchanged when another enabled repeater is already default.
                }
            }
            return
        }

        switch -Exact ($choice) {
            'Enabled: Yes' { $topology['Enabled'] = $false }
            'Enabled: No' { $topology['Enabled'] = $true }
        }
        if ($choice -eq 'Enabled: Yes' -or $choice -eq 'Enabled: No') { continue }

        if ($choice -like 'Local API proxy prefix:*') {
            $value = Read-DeploymentLocalApiProxyPrefixPrompt -Title 'Local API proxy prefix' -Default $localApiProxyPrefix
            if ($value -ne $localApiProxyPrefix) { $topology['LocalApiProxyPrefix'] = $value }
            continue
        }
        if ($choice -like 'Upstream origin:*') {
            $value = Read-DeploymentTextPrompt -Title 'Upstream origin (for example https://pi2nos.hamnet.nl/)' -Default $upstream
            if ($value -ne $upstream) { $topology['UpstreamOrigin'] = $value }
            continue
        }
        if ($choice -like 'APRS base URL:*') {
            $fallbackAprs = $null
            $displayDefault = '(registry default)'
            if ($null -ne $aprs) {
                $displayDefault = [string]$aprs
            }
            else {
                $fallbackAprs = Get-DeploymentAprsBaseUrlFallback -RepeatersSection $RepeatersSection -ExcludeId $RepeaterId
                if (-not [string]::IsNullOrWhiteSpace($fallbackAprs)) { $displayDefault = $fallbackAprs }
            }
            $value = Read-DeploymentTextPrompt -Title 'APRS base URL (empty disables APRS for this deployment)' -Default $displayDefault -AllowClear
            if ($null -eq $aprs -and $value -eq '(registry default)') { continue }
            if ($null -ne $aprs -and $value -eq [string]$aprs) { continue }
            $topology['AprsBaseUrl'] = $value
            continue
        }
        if ($choice -like 'Default repeater:*') {
            $RepeatersSection['DefaultRepeaterId'] = $RepeaterId
            continue
        }
        if ($choice -eq 'Configure endpoint overrides') {
            $existing = Get-DeploymentValue $topology 'Endpoints' $null
            $overrides = Read-RuntimeEndpointOverrides -CurrentEndpoints $existing
            if ($overrides.Count -gt 0) {
                if (-not (Test-DeploymentHasKey $topology 'Endpoints')) { $topology['Endpoints'] = [ordered]@{} }
                foreach ($key in $overrides.Keys) { $topology['Endpoints'][$key] = $overrides[$key] }
            }
            continue
        }
        if ($choice -eq 'Remove deployment-only repeater' -or $choice -eq 'Remove from shared registry (tracked file)') {
            $confirmed = Read-DeploymentConfirm -Title ("Remove repeater '{0}'?" -f $RepeaterId) -Default $false
            if (-not $confirmed) { continue }
            if ($entries.Contains($RepeaterId)) { $entries.Remove($RepeaterId) }
            if ($choice -eq 'Remove from shared registry (tracked file)') {
                $registry = Read-RepeatersRegistry -Path $RegistryPath
                $remaining = @()
                foreach ($entry in @(Get-DeploymentValue $registry 'repeaters' @())) {
                    if (([string](Get-DeploymentValue $entry 'id' '')) -ine $RepeaterId) { $remaining += $entry }
                }
                $registry['repeaters'] = $remaining
                Write-RepeatersRegistry -Path $RegistryPath -Registry $registry
            }
            else {
                $extras = @(Get-DeploymentValue $RepeatersSection 'ExtraRepeaters' @() |
                    Where-Object { ([string](Get-DeploymentValue $_ 'id' '')) -ine $RepeaterId })
                $RepeatersSection['ExtraRepeaters'] = $extras
            }
            return
        }
    }
}

function Read-NewRepeaterDefinition {
    param([string]$Id, [string]$LocalApiProxyPrefix, [string]$UpstreamOrigin, [string]$AprsBaseUrl)

    $callsign = Read-DeploymentTextPrompt -Title ("Callsign for '{0}'" -f $Id) -Default ($Id.ToUpperInvariant())
    $name = Read-DeploymentTextPrompt -Title ("Display name for '{0}'" -f $Id) -Default $callsign
    $localApiProxyPrefix = Read-DeploymentLocalApiProxyPrefixPrompt -Title ("Local API proxy prefix for '{0}'" -f $Id) -Default $LocalApiProxyPrefix
    $upstreamOrigin = Read-DeploymentTextPrompt -Title ("Upstream origin for '{0}'" -f $Id) -Default $UpstreamOrigin
    $aprsBaseUrl = Read-DeploymentTextPrompt -Title ("APRS base URL for '{0}' (empty disables APRS)" -f $Id) -Default $AprsBaseUrl -AllowClear

    return [PSCustomObject]@{
        Callsign            = $callsign
        Name                = $name
        LocalApiProxyPrefix = $localApiProxyPrefix
        UpstreamOrigin      = $upstreamOrigin
        AprsBaseUrl         = $aprsBaseUrl
    }
}

function Invoke-RepeatersEditor {
    param(
        [Parameter(Mandatory)]$RepeatersSection,
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$PwaConfigurationPath,
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$NonInteractive
    )

    $registryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $ProjectRoot
    $registry = Read-RepeatersRegistry -Path $registryPath
    $templateRepeaters = @(Get-DeploymentValue $registry 'repeaters' @())
    $templateEntries = @{}
    foreach ($entry in $templateRepeaters) {
        $id = ([string](Get-DeploymentValue $entry 'id' '')).ToLowerInvariant()
        if ($id) { $templateEntries[$id] = $entry }
    }

    if (Test-DeploymentHasKey $RepeatersSection 'GoogleMapsApiKey') {
        $RepeatersSection.Remove('GoogleMapsApiKey')
    }
    if (-not (Test-DeploymentHasKey $RepeatersSection 'ApiMode') -or [string]::IsNullOrWhiteSpace([string]$RepeatersSection['ApiMode'])) {
        $RepeatersSection['ApiMode'] = 'Proxy'
    }
    if (-not (Test-DeploymentHasKey $RepeatersSection 'Entries') -or $null -eq $RepeatersSection['Entries']) {
        $RepeatersSection['Entries'] = [ordered]@{}
    }
    if (-not (Test-DeploymentHasKey $RepeatersSection 'ExtraRepeaters') -or $null -eq $RepeatersSection['ExtraRepeaters']) {
        $RepeatersSection['ExtraRepeaters'] = @()
    }

    $defaults = Get-RepeaterTopologyDefaults -ProjectRoot $ProjectRoot -PwaConfigurationPath $PwaConfigurationPath
    foreach ($id in $templateEntries.Keys) {
        if (-not (Test-DeploymentHasKey $RepeatersSection['Entries'] $id)) {
            $seed = if (Test-DeploymentHasKey $defaults $id) { $defaults[$id] } else {
                [ordered]@{ Enabled = $true; LocalApiProxyPrefix = [string](Get-DeploymentValue $templateEntries[$id] 'apiBase' ''); UpstreamOrigin = ''; AprsBaseUrl = '' }
            }
            $RepeatersSection['Entries'][$id] = Copy-DeploymentValue -Value $seed
        }
    }

    while ($true) {
        $entries = $RepeatersSection['Entries']
        $mode = [string](Get-DeploymentValue $RepeatersSection 'ApiMode' 'Proxy')
        $defaultId = [string](Get-DeploymentValue $RepeatersSection 'DefaultRepeaterId' (Get-DeploymentValue $registry 'defaultRepeaterId' ''))
        $mapsLabel = if (Test-DeploymentMapsKeySecretAvailable -ProfileName $ProfileName) { 'stored' } else { '(not set)' }

        $allIds = [System.Collections.Generic.List[string]]::new()
        foreach ($id in $templateEntries.Keys) { $allIds.Add($id) }
        foreach ($extra in @($RepeatersSection['ExtraRepeaters'])) {
            $extraId = ([string](Get-DeploymentValue $extra 'id' '')).ToLowerInvariant()
            if ($extraId -and -not $allIds.Contains($extraId)) { $allIds.Add($extraId) }
        }
        foreach ($id in @($entries.Keys)) {
            if (-not $allIds.Contains([string]$id)) { $allIds.Add([string]$id) }
        }

        $enabledIds = @($allIds | Where-Object { [bool](Get-DeploymentValue $entries[$_] 'Enabled' $true) })
        $summary = @()
        foreach ($id in $allIds) {
            $state = if ([bool](Get-DeploymentValue $entries[$id] 'Enabled' $true)) { 'enabled' } else { 'disabled' }
            $mark = if ($defaultId -ieq $id) { ' *' } else { '' }
            $summary += ("  {0}{1}: {2}" -f $id, $mark, $state)
        }

        GenXdev\Write-SpectreMarkupLine -Message ("[grey]Enabled repeaters ({0}): {1}[/]" -f $enabledIds.Count, (ConvertTo-DeploymentMarkup ($enabledIds -join ', ')))
        GenXdev\Write-SpectreLine

        $choices = @(
            ('API mode: ' + $mode),
            ('Google Maps API key: ' + $mapsLabel),
            ('Default repeater: ' + $(if ([string]::IsNullOrWhiteSpace($defaultId)) { '(none)' } else { $defaultId })),
            'Configure repeater...',
            'Add deployment-only repeater...',
            'Add repeater to shared registry (tracked file)...'
        )
        if (@($RepeatersSection['ExtraRepeaters']).Count -gt 0) { $choices += 'Remove deployment-only repeater...' }

        $choice = Read-DeploymentMenuChoice -Title 'Repeaters' -Choices $choices
        if ($null -eq $choice) { return }

        switch -Exact ($choice) {
            { $_ -like 'API mode:*' } {
                $selected = Read-DeploymentMenuChoice -Title 'API mode' -Choices @('Proxy', 'Direct') -Highlighted @($mode) -NoBack
                if ($selected) { $RepeatersSection['ApiMode'] = $selected }
                break
            }
            { $_ -like 'Google Maps API key:*' } {
                Read-DeploymentGoogleMapsApiKeySecret `
                    -ProfileName $ProfileName `
                    -ConfirmAvailability
                if (Test-DeploymentHasKey $RepeatersSection 'GoogleMapsApiKey') { $RepeatersSection.Remove('GoogleMapsApiKey') }
                break
            }
            { $_ -like 'Default repeater:*' } {
                if ($enabledIds.Count -gt 0) {
                    $selected = Read-DeploymentMenuChoice -Title 'Default repeater' -Choices $enabledIds -Highlighted @($defaultId) -NoBack
                    if ($selected) { $RepeatersSection['DefaultRepeaterId'] = $selected }
                }
                break
            }
            'Configure repeater...' {
                $selected = Read-DeploymentMenuChoice -Title 'Select repeater' -Choices @($allIds)
                if ($selected) {
                    Invoke-RepeaterEntryEditor -RepeaterId $selected -RepeatersSection $RepeatersSection -TemplateEntries $templateEntries -RegistryPath $registryPath
                    $registry = Read-RepeatersRegistry -Path $registryPath
                    $templateRepeaters = @(Get-DeploymentValue $registry 'repeaters' @())
                    $templateEntries.Clear()
                    foreach ($entry in $templateRepeaters) {
                        $id = ([string](Get-DeploymentValue $entry 'id' '')).ToLowerInvariant()
                        if ($id) { $templateEntries[$id] = $entry }
                    }
                }
                break
            }
            'Add deployment-only repeater...' {
                $id = (Read-DeploymentTextPrompt -Title 'Repeater id (lowercase)' -Default '').Trim().ToLowerInvariant()
                if ([string]::IsNullOrWhiteSpace($id)) { break }
                if ($allIds.Contains($id)) {
                    GenXdev\Write-SpectreMarkupLine -Message ("[red]Repeater '{0}' already exists.[/]" -f (ConvertTo-DeploymentMarkup $id))
                    break
                }
                $seeded = if (Test-DeploymentHasKey $defaults $id) { $defaults[$id] } else { [ordered]@{ LocalApiProxyPrefix = ''; UpstreamOrigin = ''; AprsBaseUrl = '' } }
                $aprsSeed = [string](Get-DeploymentValue $seeded 'AprsBaseUrl' '')
                if ([string]::IsNullOrWhiteSpace($aprsSeed)) { $aprsSeed = [string](Get-DeploymentAprsBaseUrlFallback -RepeatersSection $RepeatersSection) }
                $definition = Read-NewRepeaterDefinition -Id $id -LocalApiProxyPrefix ([string](Get-DeploymentValue $seeded 'LocalApiProxyPrefix' '')) -UpstreamOrigin ([string](Get-DeploymentValue $seeded 'UpstreamOrigin' '')) -AprsBaseUrl $aprsSeed
                $entry = [ordered]@{
                    id       = $id
                    callsign = $definition.Callsign
                    name     = $definition.Name
                    apiBase  = $definition.LocalApiProxyPrefix
                    endpoints = New-DefaultRepeaterEndpoints
                }
                $RepeatersSection['ExtraRepeaters'] = @(@($RepeatersSection['ExtraRepeaters']) + $entry)
                $RepeatersSection['Entries'][$id] = [ordered]@{
                    Enabled             = $true
                    LocalApiProxyPrefix = $definition.LocalApiProxyPrefix
                    UpstreamOrigin      = $definition.UpstreamOrigin
                    AprsBaseUrl         = $definition.AprsBaseUrl
                }
                break
            }
            'Add repeater to shared registry (tracked file)...' {
                $id = (Read-DeploymentTextPrompt -Title 'Repeater id (lowercase)' -Default '').Trim().ToLowerInvariant()
                if ([string]::IsNullOrWhiteSpace($id)) { break }
                if ($templateEntries.ContainsKey($id)) {
                    GenXdev\Write-SpectreMarkupLine -Message ("[red]Repeater '{0}' already exists in the shared registry.[/]" -f (ConvertTo-DeploymentMarkup $id))
                    break
                }
                $seeded = if (Test-DeploymentHasKey $defaults $id) { $defaults[$id] } else { [ordered]@{ LocalApiProxyPrefix = ''; UpstreamOrigin = ''; AprsBaseUrl = '' } }
                $aprsSeed = [string](Get-DeploymentValue $seeded 'AprsBaseUrl' '')
                if ([string]::IsNullOrWhiteSpace($aprsSeed)) { $aprsSeed = [string](Get-DeploymentAprsBaseUrlFallback -RepeatersSection $RepeatersSection) }
                $definition = Read-NewRepeaterDefinition -Id $id -LocalApiProxyPrefix ([string](Get-DeploymentValue $seeded 'LocalApiProxyPrefix' '')) -UpstreamOrigin ([string](Get-DeploymentValue $seeded 'UpstreamOrigin' '')) -AprsBaseUrl $aprsSeed
                $entry = [ordered]@{
                    id       = $id
                    callsign = $definition.Callsign
                    name     = $definition.Name
                    apiBase  = $definition.LocalApiProxyPrefix
                    endpoints = New-DefaultRepeaterEndpoints
                }
                $registry['repeaters'] = @(@(Get-DeploymentValue $registry 'repeaters' @()) + $entry)
                Write-RepeatersRegistry -Path $registryPath -Registry $registry
                $templateEntries[$id] = $entry
                $RepeatersSection['Entries'][$id] = [ordered]@{
                    Enabled             = $true
                    LocalApiProxyPrefix = $definition.LocalApiProxyPrefix
                    UpstreamOrigin      = $definition.UpstreamOrigin
                    AprsBaseUrl         = $definition.AprsBaseUrl
                }
                GenXdev\Write-SpectreMarkupLine -Message ("[green]Added '{0}' to {1}.[/]" -f (ConvertTo-DeploymentMarkup $id), (ConvertTo-DeploymentMarkup $registryPath))
                break
            }
            'Remove deployment-only repeater...' {
                $extras = @($RepeatersSection['ExtraRepeaters'])
                $extraIds = @($extras | ForEach-Object { [string](Get-DeploymentValue $_ 'id' '') } | Where-Object { $_ -ne '' })
                if ($extraIds.Count -gt 0) {
                    $selected = Read-DeploymentMenuChoice -Title 'Remove deployment-only repeater' -Choices $extraIds
                    if ($selected) {
                        $confirmed = Read-DeploymentConfirm -Title ("Remove deployment-only repeater '{0}'?" -f $selected) -Default $false
                        if ($confirmed) {
                            $RepeatersSection['ExtraRepeaters'] = @($extras | Where-Object { ([string](Get-DeploymentValue $_ 'id' '')) -ine $selected })
                            if ($entries.Contains($selected)) { $entries.Remove($selected) }
                        }
                    }
                }
                break
            }
        }
    }
}

# ---------------------------------------------------------------------------
# Transport editor UI
# ---------------------------------------------------------------------------

function Get-DeploymentAprsBaseUrlFallback {
    param(
        $RepeatersSection,
        [string]$ExcludeId = ''
    )

    if ($null -eq $RepeatersSection -or -not ($RepeatersSection -is [System.Collections.IDictionary])) { return $null }
    $entries = Get-DeploymentValue $RepeatersSection 'Entries' $null
    if ($entries -is [System.Collections.IDictionary]) {
        foreach ($entryId in $entries.Keys) {
            if ([string]$entryId -ieq $ExcludeId) { continue }
            $candidate = [string](Get-DeploymentValue $entries[$entryId] 'AprsBaseUrl' '')
            if (-not [string]::IsNullOrWhiteSpace($candidate)) { return $candidate }
        }
    }
    return $null
}

function Read-DeploymentLocalApiProxyPrefixPrompt {
    param(
        [string]$Title = 'Local API proxy prefix',
        [string]$Default = ''
    )

    Write-DeploymentBullet -Label 'Example' -Text 'pi3utr/ or leave empty for /' -LabelColor 'yellow'
    return Read-DeploymentTextPrompt -Title $Title -Default $Default -AllowClear
}

function Read-DeploymentRemotePathPrompt {
    param(
        [string]$Default = '',
        [switch]$IsAprsServer,
        [string]$UserName = ''
    )

    if ($IsAprsServer) {
        if ([string]::IsNullOrWhiteSpace($Default) -and -not [string]::IsNullOrWhiteSpace($UserName)) {
            $Default = "/home/$UserName/aprsserver"
        }
        Write-DeploymentBullet -Label 'Example' -Text '/home/username/aprsserver (application folder for the APRS server)' -LabelColor 'yellow'
    }
    else {
        Write-DeploymentBullet -Label 'Example' -Text '/var/www/html on Linux (Apache default document root on Debian/Ubuntu), or C:\inetpub\sites\<site> on Windows IIS' -LabelColor 'yellow'
        if ([string]::IsNullOrWhiteSpace($Default)) { $Default = '/var/www/html' }
    }
    return Read-DeploymentTextPrompt -Title 'Remote path' -Default $Default
}

function Invoke-DeploySettingsEditor {
    param(
        [Parameter(Mandatory)][string]$Title,
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$ProfileName,
        [string]$DefaultSecretName,
        [switch]$IsAprsServer,
        [switch]$NonInteractive
    )

    $showFilePatterns = -not $IsAprsServer
    while ($true) {
        $transport = [string](Get-DeploymentValue $DeploySettings 'Transport' 'None')
        $choices = @('Transport: ' + $transport)
        switch ($transport.ToLowerInvariant()) {
            'local' {
                $choices += 'Local path: ' + [string](Get-DeploymentValue $DeploySettings 'LocalPath' '')
                $choices += 'Mirror: ' + $(if ([bool](Get-DeploymentValue $DeploySettings 'Mirror' $false)) { 'Yes' } else { 'No' })
                if ($showFilePatterns) {
                    $choices += 'Exclude patterns: ' + (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Exclude' @()))
                    $choices += 'Preserve patterns: ' + (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Preserve' @()))
                }
            }
            'sftp' {
                $choices += 'Server: ' + [string](Get-DeploymentValue $DeploySettings 'Server' '')
                $choices += 'Port: ' + [string](Get-DeploymentValue $DeploySettings 'Port' 22)
                $choices += 'User name: ' + [string](Get-DeploymentValue $DeploySettings 'UserName' '')
                $choices += 'Remote path: ' + [string](Get-DeploymentValue $DeploySettings 'RemotePath' '')
                if ($showFilePatterns) {
                    $choices += 'Exclude patterns: ' + (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Exclude' @()))
                    $choices += 'Preserve patterns: ' + (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Preserve' @()))
                }
                $choices += 'Set password now'
            }
            'openssh' {
                $choices += 'Server: ' + [string](Get-DeploymentValue $DeploySettings 'Server' '')
                $choices += 'Port: ' + [string](Get-DeploymentValue $DeploySettings 'Port' 22)
                $choices += 'User name: ' + [string](Get-DeploymentValue $DeploySettings 'UserName' '')
                $choices += 'Remote path: ' + [string](Get-DeploymentValue $DeploySettings 'RemotePath' '')
                $choices += 'Identity file (optional): ' + [string](Get-DeploymentValue $DeploySettings 'IdentityFile' '')
                if ($showFilePatterns) {
                    $choices += 'Exclude patterns: ' + (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Exclude' @()))
                    $choices += 'Preserve patterns: ' + (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Preserve' @()))
                }
            }
            'custom' {
                $choices += 'Script: ' + [string](Get-DeploymentValue $DeploySettings 'Script' '')
                $choices += 'Arguments: ' + [string](Get-DeploymentValue $DeploySettings 'Arguments' '')
            }
        }
        Write-DeploymentHeader $Title
        $choice = Read-DeploymentMenuChoice -Title $Title -Choices $choices
        if ($null -eq $choice) { return }

        if ($choice -like 'Transport:*') {
            $transportOptions = if ($IsAprsServer) { @('None', 'Sftp', 'OpenSsh', 'Custom') } else { @('None', 'Local', 'Sftp', 'OpenSsh', 'Custom') }
            Write-DeploymentTransportOptionsHelp -IsAprsServer:$IsAprsServer
            $selected = Read-DeploymentMenuChoice -Title 'Transport' -Choices $transportOptions -Highlighted @($transport) -NoBack
            if ($selected) {
                $DeploySettings['Transport'] = $selected
            }
            continue
        }
        if ($choice -like 'Local path:*') {
            $DeploySettings['LocalPath'] = Read-DeploymentTextPrompt -Title 'Local path' -Default ([string](Get-DeploymentValue $DeploySettings 'LocalPath' ''))
            continue
        }
        if ($choice -like 'Mirror:*') {
            $DeploySettings['Mirror'] = Read-DeploymentConfirm -Title 'Mirror destination (delete files not in source)?' -Default ([bool](Get-DeploymentValue $DeploySettings 'Mirror' $true))
            continue
        }
        if ($choice -like 'Server:*') {
            $DeploySettings['Server'] = Read-DeploymentTextPrompt -Title 'Server' -Default ([string](Get-DeploymentValue $DeploySettings 'Server' ''))
            continue
        }
        if ($choice -like 'Port:*') {
            $value = Read-DeploymentTextPrompt -Title 'Port' -Default ([string](Get-DeploymentValue $DeploySettings 'Port' 22))
            $parsed = 0
            if ([int]::TryParse($value, [ref]$parsed)) { $DeploySettings['Port'] = $parsed }
            continue
        }
        if ($choice -like 'User name:*') {
            $DeploySettings['UserName'] = Read-DeploymentTextPrompt -Title 'User name' -Default ([string](Get-DeploymentValue $DeploySettings 'UserName' ''))
            continue
        }
        if ($choice -like 'Remote path:*') {
            $DeploySettings['RemotePath'] = Read-DeploymentRemotePathPrompt -Default ([string](Get-DeploymentValue $DeploySettings 'RemotePath' '')) -IsAprsServer:$IsAprsServer -UserName ([string](Get-DeploymentValue $DeploySettings 'UserName' ''))
            continue
        }
        if ($choice -like 'Identity file (optional):*') {
            Write-DeploymentBullet -Label 'Identity file' -Text 'Optional; uses the OpenSSH client with your SSH config, ssh-agent, keys, and SSH certificates. Leave empty to use your SSH configuration/agent.' -LabelColor 'yellow'
            $DeploySettings['IdentityFile'] = Read-DeploymentTextPrompt -Title 'Identity file (optional, e.g. ~/.ssh/id_ed25519)' -Default ([string](Get-DeploymentValue $DeploySettings 'IdentityFile' '')) -AllowClear
            continue
        }
        if ($choice -like 'Exclude patterns:*') {
            $value = Read-DeploymentTextPrompt -Title 'Exclude patterns (comma separated)' -Default (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Exclude' @()))
            $DeploySettings['Exclude'] = @(Split-DeploymentList $value)
            continue
        }
        if ($choice -like 'Preserve patterns:*') {
            $value = Read-DeploymentTextPrompt -Title 'Preserve patterns (comma separated)' -Default (Join-DeploymentList (Get-DeploymentValue $DeploySettings 'Preserve' @()))
            $DeploySettings['Preserve'] = @(Split-DeploymentList $value)
            continue
        }
        if ($choice -like 'Script:*') {
            $DeploySettings['Script'] = Read-DeploymentTextPrompt -Title 'Custom script path (relative to solution root)' -Default ([string](Get-DeploymentValue $DeploySettings 'Script' ''))
            continue
        }
        if ($choice -like 'Arguments:*') {
            $DeploySettings['Arguments'] = Read-DeploymentTextPrompt -Title 'Custom script arguments' -Default ([string](Get-DeploymentValue $DeploySettings 'Arguments' ''))
            continue
        }
        if ($choice -eq 'Set password now') {
            $secretName = [string](Get-DeploymentValue $DeploySettings 'PasswordSecret' $DefaultSecretName)
            if ([string]::IsNullOrWhiteSpace($secretName)) { $secretName = $DefaultSecretName }
            Write-DeploymentInfo 'Enter the SFTP password to store encrypted for this user, or leave empty to skip (for example when using SSH certificates via the OpenSsh transport).'
            $secret = Read-DeploymentTextPrompt -Title 'Password (optional; stored encrypted for this user; leave empty to skip)' -Secret
            if (-not [string]::IsNullOrEmpty($secret)) {
                $secure = ConvertTo-DeploymentSecureString -Text $secret
                $secretPath = Save-DeploymentSecret -SecretName $secretName -Password $secure
                GenXdev\Write-SpectreMarkupLine -Message ("[green]Stored encrypted password secret '{0}' at {1}[/]" -f (ConvertTo-DeploymentMarkup $secretName), (ConvertTo-DeploymentMarkup $secretPath))
            }
            continue
        }
    }
}

# ---------------------------------------------------------------------------
# Profile editor and menu
# ---------------------------------------------------------------------------

function New-DeploymentProfileDefaults {
    param([Parameter(Mandatory)][string]$WorkspaceRoot)

    $projectRoot = Join-Path $WorkspaceRoot 'projects/repeaters'
    $pwaPath = Get-DeploymentPwaConfigurationTemplatePath -ProjectRoot $projectRoot
    $registryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $projectRoot
    $topology = [ordered]@{}
    if (Test-Path -LiteralPath $registryPath) {
        $topology = Get-RepeaterTopologyDefaults -ProjectRoot $projectRoot -PwaConfigurationPath $pwaPath
    }

    $siteUrl = ''
    $virtualDir = ''
    $swScope = ''
    $httpsRedirect = $true
    $robotsIndex = $false
    $robotsFollow = $false
    if (Test-Path -LiteralPath $pwaPath) {
        $config = Get-Content -LiteralPath $pwaPath -Raw | ConvertFrom-Json -AsHashtable -Depth 100
        foreach ($plugin in @(Get-DeploymentValue $config 'Plugins' @())) {
            if ([string](Get-DeploymentValue $plugin 'PluginName' '') -eq 'PWAMetaPlugin') {
                $meta = Get-DeploymentValue $plugin 'PluginConfiguration' $null
                $app = Get-DeploymentValue $meta 'AppMetaData' $null
                $siteUrl = [string](Get-DeploymentValue $app 'SiteUrlOptimized' '')
                $virtualDir = [string](Get-DeploymentValue $app 'VirtualDir' '')
                $web = Get-DeploymentValue $meta 'WebServer' $null
                $httpsRedirect = [bool](Get-DeploymentValue $web 'EnableHttpsRedirect' $true)
                $sw = Get-DeploymentValue $meta 'ServiceWorker' $null
                $swScope = [string](Get-DeploymentValue $sw 'Scope' '')
                break
            }
        }
    }

    return [ordered]@{
        Optimized            = $true
        SiteUrl              = $siteUrl
        Robots               = [ordered]@{ Index = $robotsIndex; Follow = $robotsFollow }
        VirtualDir           = $virtualDir
        ServiceWorkerScope   = $swScope
        EnableHttpsRedirect  = $httpsRedirect
        Repeaters            = [ordered]@{
            ApiMode        = 'Proxy'
            Entries        = $topology
            ExtraRepeaters = @()
            Deploy         = [ordered]@{
                Transport = 'None'
            }
        }
        AprsServer           = [ordered]@{
            Deploy = [ordered]@{ Transport = 'None' }
        }
    }
}

function Show-DeploymentProfileSummary {
    param([string]$Name, $ProfileData)

    Write-DeploymentHeader ("Profile: {0}" -f $Name)
    $lines = @(
        ('Build mode: {0}' -f $(if (Test-DeploymentProfileOptimized -ProfileData $ProfileData) { 'Optimized' } else { 'UnOptimized' })),
        ('Site URL: {0}' -f [string](Get-DeploymentValue $ProfileData 'SiteUrl' '')),
        ('Robots: index={0}, follow={1}' -f [bool](Get-DeploymentValue (Get-DeploymentValue $ProfileData 'Robots' $null) 'Index' $false), [bool](Get-DeploymentValue (Get-DeploymentValue $ProfileData 'Robots' $null) 'Follow' $false))
    )
    $repeaters = Get-DeploymentValue $ProfileData 'Repeaters' $null
    if ($repeaters -is [System.Collections.IDictionary]) {
        $lines += ('Repeaters API mode: {0}' -f [string](Get-DeploymentValue $repeaters 'ApiMode' 'Proxy'))
        $lines += ('Repeaters deploy transport: {0}' -f [string](Get-DeploymentValue (Get-DeploymentValue $repeaters 'Deploy' $null) 'Transport' 'None'))
    }
    $aprs = Get-DeploymentValue (Get-DeploymentValue $ProfileData 'AprsServer' $null) 'Deploy' $null
    $lines += ('APRS deploy transport: {0}' -f [string](Get-DeploymentValue $aprs 'Transport' 'None'))
    foreach ($line in $lines) {
        GenXdev\Write-SpectreMarkupLine -Message ('  ' + (ConvertTo-DeploymentMarkup $line))
    }
    GenXdev\Write-SpectreLine
}

function Invoke-DeploymentTransportWizardSettings {
    param(
        [Parameter(Mandatory)][string]$Label,
        [Parameter(Mandatory)]$DeploySettings,
        [Parameter(Mandatory)][string]$DefaultSecretName,
        [switch]$AllowLocal,
        [switch]$IsAprsServer
    )

    Write-DeploymentHeader ("{0} deployment transport" -f $Label)
    if ($Label -ieq 'APRS server') {
        Write-DeploymentInfo 'Publishing configuration for the optional PHP APRS ingest/API server. This is separate from the repeaters web app and is the last part of the wizard.'
    }
    else {
        Write-DeploymentInfo 'How the built repeaters web app is published to the server. Choose None to build only without uploading.'
    }
    $current = [string](Get-DeploymentValue $DeploySettings 'Transport' 'None')
    if ([string]::IsNullOrWhiteSpace($current)) { $current = 'None' }

    $options = @('None')
    if ($AllowLocal) { $options += 'Local' }
    $options += @('Sftp', 'OpenSsh', 'Custom')

    Write-DeploymentTransportOptionsHelp -IsAprsServer:(-not $AllowLocal)
    $selected = Read-DeploymentMenuChoice -Title ("{0} transport" -f $Label) -Choices $options -Highlighted @($current) -NoBack
    if ($selected) { $DeploySettings['Transport'] = $selected }
    if ([string]::IsNullOrWhiteSpace([string](Get-DeploymentValue $DeploySettings 'Transport' ''))) { $DeploySettings['Transport'] = 'None' }

    $transport = [string]$DeploySettings['Transport']
    switch ($transport.ToLowerInvariant()) {
        'none' {
            Write-DeploymentBullet -Label 'None' -Text 'The build output is created but nothing is uploaded or deployed.'
        }
        'local' {
            Write-DeploymentBullet -Label 'Local' -Text 'Copies the build output to a local or UNC folder.'
            $DeploySettings['LocalPath'] = Read-DeploymentTextPrompt -Title 'Local path' -Default ([string](Get-DeploymentValue $DeploySettings 'LocalPath' ''))
            $DeploySettings['Mirror'] = Read-DeploymentConfirm -Title 'Mirror destination (delete files not in source)?' -Default ([bool](Get-DeploymentValue $DeploySettings 'Mirror' $true))
        }
        'sftp' {
            Write-DeploymentBullet -Label 'Sftp' -Text 'Uploads over SFTP using password authentication with an encrypted local password secret.'
            $DeploySettings['Server'] = Read-DeploymentTextPrompt -Title 'Server' -Default ([string](Get-DeploymentValue $DeploySettings 'Server' ''))
            $portText = Read-DeploymentTextPrompt -Title 'Port' -Default ([string](Get-DeploymentValue $DeploySettings 'Port' 22))
            $port = 0
            if ([int]::TryParse($portText, [ref]$port)) { $DeploySettings['Port'] = $port }
            $DeploySettings['UserName'] = Read-DeploymentTextPrompt -Title 'User name' -Default ([string](Get-DeploymentValue $DeploySettings 'UserName' ''))
            $DeploySettings['RemotePath'] = Read-DeploymentRemotePathPrompt -Default ([string](Get-DeploymentValue $DeploySettings 'RemotePath' '')) -IsAprsServer:(-not $AllowLocal) -UserName ([string](Get-DeploymentValue $DeploySettings 'UserName' ''))
            $secretName = [string](Get-DeploymentValue $DeploySettings 'PasswordSecret' $DefaultSecretName)
            if ([string]::IsNullOrWhiteSpace($secretName)) { $secretName = $DefaultSecretName }
            if (-not (Test-DeploymentSecretAvailable -SecretName $secretName)) {
                Write-DeploymentSecretPromptHeader `
                    -Warning ("No usable stored password for SFTP secret '{0}' (missing, unreadable, or not decryptable for this user/machine)." -f $secretName) `
                    -Instruction 'Leave the password empty to skip it; you can set it later under transport settings, or use the OpenSsh transport for SSH keys/certificates without a password.'
                $secretText = Read-DeploymentTextPrompt -Title '>' -Secret
                if (-not [string]::IsNullOrEmpty($secretText)) {
                    $secretPath = Save-DeploymentSecret -SecretName $secretName -Password (ConvertTo-DeploymentSecureString -Text $secretText)
                    GenXdev\Write-SpectreMarkupLine -Message ("[green]Stored encrypted password secret '{0}' at {1}[/]" -f (ConvertTo-DeploymentMarkup $secretName), (ConvertTo-DeploymentMarkup $secretPath))
                }
            }
        }
        'openssh' {
            Write-DeploymentBullet -Label 'OpenSsh' -Text 'Uploads using the system OpenSSH client, honoring your SSH config, ssh-agent, keys, and SSH certificates. No password is needed.'
            $DeploySettings['Server'] = Read-DeploymentTextPrompt -Title 'Server' -Default ([string](Get-DeploymentValue $DeploySettings 'Server' ''))
            $portText = Read-DeploymentTextPrompt -Title 'Port' -Default ([string](Get-DeploymentValue $DeploySettings 'Port' 22))
            $port = 0
            if ([int]::TryParse($portText, [ref]$port)) { $DeploySettings['Port'] = $port }
            $DeploySettings['UserName'] = Read-DeploymentTextPrompt -Title 'User name' -Default ([string](Get-DeploymentValue $DeploySettings 'UserName' ''))
            $DeploySettings['RemotePath'] = Read-DeploymentRemotePathPrompt -Default ([string](Get-DeploymentValue $DeploySettings 'RemotePath' '')) -IsAprsServer:(-not $AllowLocal) -UserName ([string](Get-DeploymentValue $DeploySettings 'UserName' ''))
            Write-DeploymentBullet -Label 'Identity file' -Text 'Optional (e.g. ~/.ssh/id_ed25519); leave empty to use your SSH configuration/agent.' -LabelColor 'yellow'
            $DeploySettings['IdentityFile'] = Read-DeploymentTextPrompt -Title 'Identity file (optional)' -Default ([string](Get-DeploymentValue $DeploySettings 'IdentityFile' '')) -AllowClear
        }
        'custom' {
            Write-DeploymentBullet -Label 'Custom' -Text 'Runs your own deployment script with the configured arguments.'
            $DeploySettings['Script'] = Read-DeploymentTextPrompt -Title 'Custom script path (relative to solution root)' -Default ([string](Get-DeploymentValue $DeploySettings 'Script' ''))
            $DeploySettings['Arguments'] = Read-DeploymentTextPrompt -Title 'Custom script arguments' -Default ([string](Get-DeploymentValue $DeploySettings 'Arguments' ''))
        }
    }

}

function Invoke-DeploymentRepeatersWizardSettings {
    param(
        [Parameter(Mandatory)]$ProfileData,
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$ProfileName
    )

    $registry = Read-RepeatersRegistry -Path (Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $ProjectRoot)
    $section = Get-DeploymentValue $ProfileData 'Repeaters' $null
    if (-not ($section -is [System.Collections.IDictionary])) {
        $section = [ordered]@{
            ApiMode        = 'Proxy'
            Entries        = [ordered]@{}
            ExtraRepeaters = @()
            Deploy         = [ordered]@{ Transport = 'None' }
        }
        $ProfileData['Repeaters'] = $section
    }
    if (Test-DeploymentHasKey $section 'GoogleMapsApiKey') {
        $section.Remove('GoogleMapsApiKey')
    }
    if (-not (Test-DeploymentHasKey $section 'Entries') -or -not ($section['Entries'] -is [System.Collections.IDictionary])) {
        $section['Entries'] = [ordered]@{}
    }

    Write-DeploymentHeader 'Repeaters API topology'
    Write-DeploymentInfo 'Configure which repeaters this deployment shows and where their live/history/profile data comes from. These settings describe the repeaters web app data sources, not the APRS server deployment.'
    Write-DeploymentInfo 'Choose how the web app loads repeater data:'
    Write-DeploymentBullet -Label 'Proxy' -Text 'Requests go through this site web server reverse proxy (same-origin).'
    Write-DeploymentBullet -Label 'Direct' -Text 'The browser calls the upstream origins directly (requires CORS on the upstreams and automatic CSP origins).'
    $currentMode = [string](Get-DeploymentValue $section 'ApiMode' 'Proxy')
    $apiMode = Read-DeploymentMenuChoice -Title 'API mode' -Choices @('Proxy', 'Direct') -Highlighted @($currentMode) -NoBack
    if ($apiMode) { $section['ApiMode'] = $apiMode }

    Read-DeploymentGoogleMapsApiKeySecret `
        -ProfileName $ProfileName `
        -SkipWhenStored `
        -ConfirmAvailability

    $defaults = Get-RepeaterTopologyDefaults -ProjectRoot $ProjectRoot -PwaConfigurationPath (Get-DeploymentPwaConfigurationTemplatePath -ProjectRoot $ProjectRoot)
    $knownAprsBackend = Get-DeploymentAprsBaseUrlFallback -RepeatersSection $section
    $enabledIds = [System.Collections.Generic.List[string]]::new()

    foreach ($entry in @(Get-DeploymentValue $registry 'repeaters' @())) {
        $id = ([string](Get-DeploymentValue $entry 'id' '')).ToLowerInvariant()
        if ([string]::IsNullOrWhiteSpace($id)) { continue }

        if (-not (Test-DeploymentHasKey $section['Entries'] $id)) {
            $seed = if (Test-DeploymentHasKey $defaults $id) {
                Copy-DeploymentValue -Value $defaults[$id]
            }
            else {
                [ordered]@{
                    Enabled             = $true
                    LocalApiProxyPrefix = [string](Get-DeploymentValue $entry 'apiBase' '')
                    UpstreamOrigin      = ''
                    AprsBaseUrl         = ''
                }
            }
            $section['Entries'][$id] = $seed
        }
        $topology = $section['Entries'][$id]

        Write-DeploymentHeader ("Repeater: {0}" -f $id)
        Write-DeploymentInfo ("Per-repeater settings for '{0}': whether it is enabled on this deployment, its local API proxy prefix, upstream API origin, and optional APRS base URL." -f $id)
        $enabled = Read-DeploymentConfirm -Title ("Enable repeater '{0}'?" -f $id) -Default ([bool](Get-DeploymentValue $topology 'Enabled' $true))
        $topology['Enabled'] = $enabled
        if (-not $enabled) { continue }
        $enabledIds.Add($id)

        $prefixDefault = [string](Get-DeploymentValue $topology 'LocalApiProxyPrefix' ([string](Get-DeploymentValue $entry 'apiBase' '')))
        $topology['LocalApiProxyPrefix'] = Read-DeploymentLocalApiProxyPrefixPrompt -Title ("Local API proxy prefix for '{0}'" -f $id) -Default $prefixDefault

        Write-DeploymentInfo 'Upstream origin is the base URL of this repeater backend API, e.g. https://pi2nos.hamnet.nl/'
        $upstreamDefault = [string](Get-DeploymentValue $topology 'UpstreamOrigin' '')
        $topology['UpstreamOrigin'] = Read-DeploymentTextPrompt -Title ("Upstream origin for '{0}'" -f $id) -Default $upstreamDefault

        Write-DeploymentInfo 'APRS base URL points at the APRS server API (events/stations), e.g. https://pi2nos.hamnet.nl/api/aprs/. Leave empty to disable APRS for this repeater.'
        $aprs = Get-DeploymentValue $topology 'AprsBaseUrl' $null
        $displayDefault = if ($null -eq $aprs) {
            if (-not [string]::IsNullOrWhiteSpace($knownAprsBackend)) { $knownAprsBackend } else { '(registry default)' }
        }
        else { [string]$aprs }
        $aprsValue = Read-DeploymentTextPrompt -Title ("APRS base URL for '{0}' (empty disables APRS)" -f $id) -Default $displayDefault -AllowClear
        if ($null -eq $aprs -and $aprsValue -eq '(registry default)') { }
        elseif ($null -ne $aprs -and $aprsValue -eq [string]$aprs) { }
        else { $topology['AprsBaseUrl'] = $aprsValue }
        if (-not [string]::IsNullOrWhiteSpace($aprsValue) -and $aprsValue -ne '(registry default)') {
            $knownAprsBackend = $aprsValue
        }
    }

    if ($enabledIds.Count -gt 0) {
        $currentDefault = [string](Get-DeploymentValue $section 'DefaultRepeaterId' (Get-DeploymentValue $registry 'defaultRepeaterId' $enabledIds[0]))
        $options = [System.Collections.Generic.List[string]]::new()
        foreach ($id in $enabledIds) { $options.Add($id) }
        if (-not $options.Contains($currentDefault)) { $options.Add($currentDefault) }
        Write-DeploymentInfo 'Default repeater is the one opened when the site loads without a repeater in the URL.'
        $selected = Read-DeploymentMenuChoice -Title 'Default repeater' -Choices @($options.ToArray()) -Highlighted @($currentDefault) -NoBack
        if ($selected) { $section['DefaultRepeaterId'] = $selected }
    }
}

function Read-DeploymentGoogleMapsApiKeySecret {
    param(
        [Parameter(Mandatory)][string]$ProfileName,
        [switch]$SkipWhenStored,
        [switch]$ConfirmAvailability
    )

    $secretName = Get-DeploymentMapsKeySecretName -ProfileName $ProfileName
    $available = Test-DeploymentMapsKeySecretAvailable -ProfileName $ProfileName
    if ($SkipWhenStored -and $available) {
        Write-DeploymentInfo ("Using stored Google Maps API key secret '{0}'." -f $secretName)
        return
    }

    if ($ConfirmAvailability -and -not $available) {
        Write-DeploymentInfo 'The site uses the Google Maps JavaScript API for the map. A referrer-restricted browser API key is needed for production and staging deployments.'
        $hasKeyDefault = $false
        while (-not (Read-DeploymentConfirm -Title 'Do you have a Google Maps API key?' -Default $hasKeyDefault)) {
            Write-DeploymentInfo 'Opening Google Cloud Console in your browser to create or enable a Maps JavaScript API key...' -Color 'yellow'
            GenXdev\Write-SpectreLine
            try {
                GenXdev\Open-Webbrowser -Url 'https://console.cloud.google.com/apis/library/maps-backend.googleapis.com' | Out-Null
            }
            catch {
                Write-Warning ("Could not open browser: {0}" -f $_.Exception.Message)
            }
            $hasKeyDefault = $false
        }
    }

    if ($available) {
        Write-DeploymentInfo ("A stored Google Maps API key secret '{0}' exists. Enter a new key to replace it, or leave empty to keep it." -f $secretName)
        $title = ("Google Maps API key ({0}; leave empty to keep stored key)" -f $secretName)
        $value = Read-DeploymentTextPrompt -Title $title -Secret
    }
    else {
        Write-DeploymentSecretPromptHeader `
            -Warning ("No usable stored Google Maps API key secret '{0}' exists (missing, unreadable, or not decryptable for this user/machine)." -f $secretName) `
            -Instruction 'Enter the key to store it encrypted, or leave empty to skip.'
        $value = Read-DeploymentTextPrompt -Title '>' -Secret
    }
    if ([string]::IsNullOrWhiteSpace($value)) { return }

    $trimmed = $value.Trim()
    $secretPath = Save-DeploymentSecret -SecretName $secretName -Password (ConvertTo-DeploymentSecureString -Text $trimmed)
    GenXdev\Write-SpectreMarkupLine -Message ("[green]Stored encrypted Google Maps API key secret '{0}' at {1}[/]" -f (ConvertTo-DeploymentMarkup $secretName), (ConvertTo-DeploymentMarkup $secretPath))
}

function Test-DeploymentProductionSiteHost {
    param([string]$SiteUrl)

    if (-not (Test-DeploymentAbsoluteUrl $SiteUrl)) { return $false }
    $hostName = ([System.Uri]$SiteUrl).Host.ToLowerInvariant()
    return $hostName -in @('pi2nos.hamnet.nl', 'pi3utr.hamnet.nl', 'pi2nos.hamnet.nl', 'pi3utr.hamnet.nl')
}

function Read-DeploymentRobotsSetting {
    param([string]$SiteUrl)

    if (Test-DeploymentProductionSiteHost -SiteUrl $SiteUrl) {
        Write-DeploymentInfo 'Search engine indexing: index, follow (production host).'
        return [ordered]@{ Index = $true; Follow = $true }
    }

    Write-DeploymentInfo 'Search engine indexing: staging and prototype sites default to noindex, nofollow so they do not compete with the official sites in search results.'
    $allowIndexing = Read-DeploymentConfirm -Title 'Allow search engines to index and follow this site (index, follow)?' -Default $false
    return [ordered]@{ Index = $allowIndexing; Follow = $allowIndexing }
}

function Read-DeploymentBuildModeChoice {
    param([bool]$CurrentOptimized = $true)

    Write-DeploymentInfo 'Choose the build mode:'
    Write-DeploymentBullet -Label 'Optimized' -Text 'Production deployment.'
    Write-DeploymentBullet -Label 'UnOptimized' -Text 'Staging/prototype deployment with different settings and TypeScript source maps for debugging in browser DevTools.' -LabelColor 'yellow'
    GenXdev\Write-SpectreLine

    $optimizedChoice = 'Optimized (production)'
    $unoptimizedChoice = 'UnOptimized (staging/prototype, TypeScript source maps for DevTools)'
    $currentChoice = if ($CurrentOptimized) { $optimizedChoice } else { $unoptimizedChoice }
    $selected = Read-DeploymentMenuChoice -Title 'Build mode' -Choices @($optimizedChoice, $unoptimizedChoice) -Highlighted @($currentChoice) -NoBack
    if ($selected -eq $optimizedChoice) { return $true }
    if ($selected -eq $unoptimizedChoice) { return $false }
    return $CurrentOptimized
}

function Invoke-DeploymentProfileAllSettingsWizard {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)]$ProfileData,
        [Parameter(Mandatory)][string]$WorkspaceRoot
    )

    $projectRoot = Join-Path $WorkspaceRoot 'projects/repeaters'
    Write-DeploymentHeader ("Guided setup: {0}" -f $Name)

    $ProfileData['Optimized'] = Read-DeploymentBuildModeChoice -CurrentOptimized (Test-DeploymentProfileOptimized -ProfileData $ProfileData)

    Write-DeploymentHeader 'Site identity and search engine indexing'
    $ProfileData['SiteUrl'] = Read-DeploymentSiteUrlPrompt -Default ([string](Get-DeploymentValue $ProfileData 'SiteUrl' ''))
    $ProfileData['Robots'] = Read-DeploymentRobotsSetting -SiteUrl $ProfileData['SiteUrl']

    Invoke-DeploymentRepeatersWizardSettings -ProfileData $ProfileData -ProjectRoot $projectRoot -ProfileName $Name

    Write-DeploymentHeader 'Web app site settings (repeaters PWA)'
    Write-DeploymentInfo 'The following settings apply to the generated static repeaters website (build output, web.config/.htaccess, service worker, PWA manifest), not to the APRS server.'
    $ProfileData['VirtualDir'] = Read-DeploymentVirtualDirPrompt -Default ([string](Get-DeploymentValue $ProfileData 'VirtualDir' ''))
    $ProfileData['ServiceWorkerScope'] = Read-DeploymentServiceWorkerScopePrompt -Default ([string](Get-DeploymentValue $ProfileData 'ServiceWorkerScope' ''))
    Write-DeploymentInfo 'Emit HTTP to HTTPS redirect rules in generated web.config/.htaccess. Disable only for hosts that are served over plain HTTP.'
    $ProfileData['EnableHttpsRedirect'] = Read-DeploymentConfirm -Title 'Enable HTTP to HTTPS redirect?' -Default ([bool](Get-DeploymentValue $ProfileData 'EnableHttpsRedirect' $true))

    $repeaters = $ProfileData['Repeaters']
    if (-not (Test-DeploymentHasKey $repeaters 'Deploy') -or -not ($repeaters['Deploy'] -is [System.Collections.IDictionary])) {
        $repeaters['Deploy'] = [ordered]@{ Transport = 'None' }
    }
    Invoke-DeploymentTransportWizardSettings `
        -Label 'Repeaters' `
        -DeploySettings $repeaters['Deploy'] `
        -DefaultSecretName (Get-DeploymentDefaultSecretName -ProfileName $Name) `
        -AllowLocal

    if (-not (Test-DeploymentHasKey $ProfileData 'AprsServer') -or -not ($ProfileData['AprsServer'] -is [System.Collections.IDictionary])) {
        $ProfileData['AprsServer'] = [ordered]@{ Deploy = [ordered]@{ Transport = 'None' } }
    }
    if (-not (Test-DeploymentHasKey $ProfileData['AprsServer'] 'Deploy') -or -not ($ProfileData['AprsServer']['Deploy'] -is [System.Collections.IDictionary])) {
        $ProfileData['AprsServer']['Deploy'] = [ordered]@{ Transport = 'None' }
    }
    Invoke-DeploymentTransportWizardSettings `
        -Label 'APRS server' `
        -DeploySettings $ProfileData['AprsServer']['Deploy'] `
        -DefaultSecretName (Get-DeploymentDefaultSecretName -ProfileName $Name -Prefix 'aprs-') `
        -IsAprsServer
}

function Save-DeploymentProfileFromEditor {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)]$ProfileData,
        [Parameter(Mandatory)][string]$ProjectRoot
    )

    $siteUrl = [string](Get-DeploymentValue $ProfileData 'SiteUrl' '')
    if ([string]::IsNullOrWhiteSpace($siteUrl)) {
        GenXdev\Write-SpectreMarkupLine -Message '[red]Site URL is required.[/]'
        return $false
    }
    if (-not (Test-DeploymentAbsoluteUrl $siteUrl)) {
        GenXdev\Write-SpectreMarkupLine -Message '[red]Site URL must be an absolute http(s) URL.[/]'
        return $false
    }

    $validationFailed = $false
    if (Test-DeploymentHasKey $ProfileData 'Repeaters' -and $null -ne $ProfileData['Repeaters']) {
        $legacyRepeatersSection = $ProfileData['Repeaters']
        if ($legacyRepeatersSection -is [System.Collections.IDictionary] -and (Test-DeploymentHasKey $legacyRepeatersSection 'GoogleMapsApiKey')) {
            $legacyRepeatersSection.Remove('GoogleMapsApiKey')
        }
        try {
            $registryPath = Get-DeploymentDefaultRepeatersRegistryPath -ProjectRoot $ProjectRoot
            $registryTemplate = Read-RepeatersRegistry -Path $registryPath
            $plan = Resolve-RepeatersPlan -RegistryTemplate $registryTemplate -ProfileData $ProfileData -ProfileName $Name
        }
        catch {
            GenXdev\Write-SpectreMarkupLine -Message ('[red]' + (ConvertTo-DeploymentMarkup $_.Exception.Message) + '[/]')
            $validationFailed = $true
            $plan = $null
        }

        if (-not $validationFailed -and $null -ne $plan) {
            $placeholderIds = @()
            foreach ($entry in @($plan.Registry['repeaters'])) {
                $mapsKey = [string](Get-DeploymentValue $entry 'googleMapsApiKey' '')
                if ([string]::IsNullOrWhiteSpace($mapsKey) -or $mapsKey -eq $script:GoogleMapsApiKeyPlaceholder) {
                    $placeholderIds += [string](Get-DeploymentValue $entry 'id' '?')
                }
            }

            if ($placeholderIds.Count -gt 0) {
                $deploySettings = Get-DeploymentValue $ProfileData['Repeaters'] 'Deploy' $null
                $transport = [string](Get-DeploymentValue $deploySettings 'Transport' 'None')
                if ([string]::IsNullOrWhiteSpace($transport) -or $transport -ieq 'None') {
                    GenXdev\Write-SpectreMarkupLine -Message ('[yellow]Warning: repeater(s) {0} have no stored Google Maps API key; deployment will require a real key.[/]' -f (ConvertTo-DeploymentMarkup ($placeholderIds -join ', ')))
                }
                else {
                    GenXdev\Write-SpectreMarkupLine -Message ('[red]Repeater(s) {0} have no stored Google Maps API key. Enter the key in the profile editor so it is stored encrypted for this user/machine before deploying.[/]' -f (ConvertTo-DeploymentMarkup ($placeholderIds -join ', ')))
                    $validationFailed = $true
                }
            }
        }
    }

    if (-not $validationFailed) {
        $transportChecks = @(
            @{ Label = 'Repeaters'; Settings = (Get-DeploymentValue (Get-DeploymentValue $ProfileData 'Repeaters' $null) 'Deploy' $null) },
            @{ Label = 'APRS server'; Settings = (Get-DeploymentValue (Get-DeploymentValue $ProfileData 'AprsServer' $null) 'Deploy' $null) }
        )
        foreach ($check in $transportChecks) {
            $deploy = $check.Settings
            if ($null -eq $deploy -or -not ($deploy -is [System.Collections.IDictionary])) { continue }
            $transport = [string](Get-DeploymentValue $deploy 'Transport' 'None')
            if ([string]::IsNullOrWhiteSpace($transport)) { $transport = 'None' }
            $checkFailed = $false
            switch ($transport.ToLowerInvariant()) {
                'none' { }
                'local' {
                    if ([string]::IsNullOrWhiteSpace([string](Get-DeploymentValue $deploy 'LocalPath' ''))) {
                        GenXdev\Write-SpectreMarkupLine -Message ('[red]{0}: Local transport requires LocalPath.[/]' -f (ConvertTo-DeploymentMarkup $check.Label))
                        $checkFailed = $true
                    }
                }
                'sftp' {
                    foreach ($field in @('Server', 'UserName', 'RemotePath')) {
                        if ([string]::IsNullOrWhiteSpace([string](Get-DeploymentValue $deploy $field ''))) {
                            GenXdev\Write-SpectreMarkupLine -Message ('[red]{0}: Sftp transport requires {1}.[/]' -f (ConvertTo-DeploymentMarkup $check.Label), $field)
                            $checkFailed = $true
                        }
                    }
                }
                'openssh' {
                    foreach ($field in @('Server', 'UserName', 'RemotePath')) {
                        if ([string]::IsNullOrWhiteSpace([string](Get-DeploymentValue $deploy $field ''))) {
                            GenXdev\Write-SpectreMarkupLine -Message ('[red]{0}: OpenSsh transport requires {1}.[/]' -f (ConvertTo-DeploymentMarkup $check.Label), $field)
                            $checkFailed = $true
                        }
                    }
                    $identityFile = [string](Get-DeploymentValue $deploy 'IdentityFile' '')
                    if (-not [string]::IsNullOrWhiteSpace($identityFile)) {
                        $resolvedIdentity = Resolve-DeploymentUserPath -Path $identityFile
                        if (-not (Test-Path -LiteralPath $resolvedIdentity -PathType Leaf)) {
                            GenXdev\Write-SpectreMarkupLine -Message ('[red]{0}: identity file not found: {1}[/]' -f (ConvertTo-DeploymentMarkup $check.Label), (ConvertTo-DeploymentMarkup $resolvedIdentity))
                            $checkFailed = $true
                        }
                    }
                }
                'custom' {
                    if ([string]::IsNullOrWhiteSpace([string](Get-DeploymentValue $deploy 'Script' ''))) {
                        GenXdev\Write-SpectreMarkupLine -Message ('[red]{0}: Custom transport requires Script.[/]' -f (ConvertTo-DeploymentMarkup $check.Label))
                        $checkFailed = $true
                    }
                }
                default {
                    GenXdev\Write-SpectreMarkupLine -Message ('[red]{0}: unsupported transport {1}.[/]' -f (ConvertTo-DeploymentMarkup $check.Label), (ConvertTo-DeploymentMarkup $transport))
                    $checkFailed = $true
                }
            }

            if (-not $checkFailed -and $transport -ieq 'Sftp') {
                $passwordSecret = [string](Get-DeploymentValue $deploy 'PasswordSecret' '')
                if ([string]::IsNullOrWhiteSpace($passwordSecret)) {
                    $prefix = if ($check.Label -ieq 'APRS server') { 'aprs-' } else { 'repeaters-' }
                    $passwordSecret = Get-DeploymentDefaultSecretName -ProfileName $Name -Prefix $prefix
                }
                if (-not (Test-DeploymentSecretAvailable -SecretName $passwordSecret)) {
                    GenXdev\Write-SpectreMarkupLine -Message ('[yellow]Warning: {0}: no usable stored Sftp password yet (missing, unreadable, or not decryptable for this user/machine). The profile can be saved; set the password later under transport settings (or use OpenSsh for SSH keys/certificates).[/]' -f (ConvertTo-DeploymentMarkup $check.Label))
                }
            }

            if ($checkFailed) { $validationFailed = $true }
        }
    }

    if ($validationFailed) {
        Write-DeploymentInfo 'Nothing was saved yet; your changes are still kept in this editor session.'
        return $false
    }
    Show-DeploymentProfileSummary -Name $Name -ProfileData $ProfileData
    $confirmed = Read-DeploymentConfirm -Title ("Save profile '{0}'?" -f $Name) -Default $true
    if (-not $confirmed) { return $false }

    $settings = Read-DeploymentSettings
    $defaultProfile = [string]$settings.DefaultProfile
    if ([string]::IsNullOrWhiteSpace($defaultProfile)) { $defaultProfile = $Name }
    $profilePath = Save-DeploymentProfileFile -Name $Name -ProfileData $ProfileData
    [void](Save-DeploymentSettings -Settings ([ordered]@{ DefaultProfile = $defaultProfile }))
    Remove-DeploymentProfileDraft -Name $Name
    GenXdev\Write-SpectreMarkupLine -Message ("[green]Saved deployment profile '{0}' to {1}[/]" -f (ConvertTo-DeploymentMarkup $Name), (ConvertTo-DeploymentMarkup $profilePath))
    return $true
}

function Invoke-DeploymentProfileEditor {
    param(
        [Parameter(Mandatory)][string]$Name,
        $ExistingProfile = $null,
        [Parameter(Mandatory)][string]$WorkspaceRoot,
        [switch]$CreateNew,
        [switch]$GoStraightToWizard,
        [switch]$RepeatersOnly,
        [switch]$NonInteractive
    )

    $settings = Read-DeploymentSettings
    $isNew = $CreateNew.IsPresent -or ($null -eq $ExistingProfile)
    $profileData = if ($null -eq $ExistingProfile) { New-DeploymentProfileDefaults -WorkspaceRoot $WorkspaceRoot } else { Copy-DeploymentValue -Value $ExistingProfile }

    $projectRoot = Join-Path $WorkspaceRoot 'projects/repeaters'
    $pwaPath = Get-DeploymentPwaConfigurationTemplatePath -ProjectRoot $projectRoot

    if ($RepeatersOnly) {
        if (-not (Test-DeploymentHasKey $profileData 'Repeaters') -or $null -eq $profileData['Repeaters']) {
            $profileData['Repeaters'] = [ordered]@{
                ApiMode        = 'Proxy'
                Entries        = [ordered]@{}
                ExtraRepeaters = @()
                Deploy         = [ordered]@{ Transport = 'None' }
            }
        }
        Invoke-RepeatersEditor -RepeatersSection $profileData['Repeaters'] -ProjectRoot $projectRoot -PwaConfigurationPath $pwaPath -ProfileName $Name -NonInteractive:$NonInteractive
        [void](Save-DeploymentProfileFile -Name $Name -ProfileData $profileData)
        Remove-DeploymentProfileDraft -Name $Name
        GenXdev\Write-SpectreMarkupLine -Message ("[green]Saved repeaters settings for profile '{0}'.[/]" -f (ConvertTo-DeploymentMarkup $Name))
        return $Name
    }

    $draftData = Read-DeploymentProfileDraft -Name $Name
    if ($null -ne $draftData) {
        $resumeDraft = Read-DeploymentConfirm -Title ("Unsaved draft found for profile '{0}'. Continue with the draft values?" -f $Name) -Default $true
        if ($resumeDraft) {
            $profileData = $draftData
            Write-DeploymentInfo 'Resumed unsaved profile draft.' -Color 'yellow'
        }
        else {
            Remove-DeploymentProfileDraft -Name $Name
        }
    }

    Set-DeploymentDraftContext -Name $Name -ProfileData $profileData
    try {
    $modeSelected = $false
    $runWizardFirst = $GoStraightToWizard.IsPresent
    while ($true) {
        if ($runWizardFirst) {
            $runWizardFirst = $false
            Invoke-DeploymentProfileAllSettingsWizard -Name $Name -ProfileData $profileData -WorkspaceRoot $WorkspaceRoot
            if (Save-DeploymentProfileFromEditor -Name $Name -ProfileData $profileData -ProjectRoot $projectRoot) { return $Name }
            $modeSelected = $true
            continue
        }

        if (-not $modeSelected) {
            Write-DeploymentHeader ("Edit deployment profile: {0}" -f $Name)
            $mode = Read-DeploymentMenuChoice -Title 'How do you want to configure this profile?' -Choices @('All settings', 'Select a setting') -Highlighted @('All settings') -BackLabel '.. Exit without saving'
            if ($null -eq $mode) {
                $confirmed = Read-DeploymentConfirm -Title 'Discard changes?' -Default $false
                if ($confirmed) { Remove-DeploymentProfileDraft -Name $Name; return $null }
                continue
            }
            if ($mode -eq 'All settings') {
                Invoke-DeploymentProfileAllSettingsWizard -Name $Name -ProfileData $profileData -WorkspaceRoot $WorkspaceRoot
                if (Save-DeploymentProfileFromEditor -Name $Name -ProfileData $profileData -ProjectRoot $projectRoot) { return $Name }
                $modeSelected = $true
                continue
            }
            $modeSelected = $true
        }

        $robots = Get-DeploymentValue $profileData 'Robots' $null
        $repeaters = Get-DeploymentValue $profileData 'Repeaters' $null
        $repeatersDeploy = Get-DeploymentValue $repeaters 'Deploy' $null
        $aprsDeploy = Get-DeploymentValue (Get-DeploymentValue $profileData 'AprsServer' $null) 'Deploy' $null

        $choices = @(
            ('Build mode: ' + $(if (Test-DeploymentProfileOptimized -ProfileData $profileData) { 'Optimized' } else { 'UnOptimized' })),
            ('Site URL: ' + [string](Get-DeploymentValue $profileData 'SiteUrl' '')),
            ('Robots: ' + $(if ([bool](Get-DeploymentValue $robots 'Index' $false)) { 'index' } else { 'noindex' }) + ', ' + $(if ([bool](Get-DeploymentValue $robots 'Follow' $false)) { 'follow' } else { 'nofollow' })),
            ('Virtual dir: ' + [string](Get-DeploymentValue $profileData 'VirtualDir' '')),
            ('Service worker scope: ' + [string](Get-DeploymentValue $profileData 'ServiceWorkerScope' '')),
            ('HTTPS redirect: ' + $(if ([bool](Get-DeploymentValue $profileData 'EnableHttpsRedirect' $true)) { 'Yes' } else { 'No' })),
            'Repeaters and API topology',
            ('Repeaters deployment transport: ' + [string](Get-DeploymentValue $repeatersDeploy 'Transport' 'None')),
            ('APRS server deployment transport: ' + [string](Get-DeploymentValue $aprsDeploy 'Transport' 'None')),
            'Save profile'
        )

        Write-DeploymentHeader ("Edit deployment profile: {0}" -f $Name)
        $choice = Read-DeploymentMenuChoice -Title 'Choose a setting' -Choices $choices

        if ($null -eq $choice) {
            $confirmed = Read-DeploymentConfirm -Title 'Discard changes?' -Default $false
            if ($confirmed) { Remove-DeploymentProfileDraft -Name $Name; return $null }
            continue
        }

        if ($choice -eq 'Save profile') {
            if (Save-DeploymentProfileFromEditor -Name $Name -ProfileData $profileData -ProjectRoot $projectRoot) { return $Name }
            continue
        }

        if ($choice -like 'Build mode:*') {
            $profileData['Optimized'] = Read-DeploymentBuildModeChoice -CurrentOptimized (Test-DeploymentProfileOptimized -ProfileData $profileData)
            continue
        }
        if ($choice -like 'Site URL:*') {
            $profileData['SiteUrl'] = Read-DeploymentSiteUrlPrompt -Default ([string](Get-DeploymentValue $profileData 'SiteUrl' ''))
            if (Test-DeploymentProductionSiteHost -SiteUrl $profileData['SiteUrl']) {
                $profileData['Robots'] = [ordered]@{ Index = $true; Follow = $true }
            }
            continue
        }
        if ($choice -like 'Robots:*') {
            $profileData['Robots'] = Read-DeploymentRobotsSetting -SiteUrl ([string](Get-DeploymentValue $profileData 'SiteUrl' ''))
            continue
        }
        if ($choice -like 'Virtual dir:*') {
            $profileData['VirtualDir'] = Read-DeploymentVirtualDirPrompt -Default ([string](Get-DeploymentValue $profileData 'VirtualDir' ''))
            continue
        }
        if ($choice -like 'Service worker scope:*') {
            $profileData['ServiceWorkerScope'] = Read-DeploymentServiceWorkerScopePrompt -Default ([string](Get-DeploymentValue $profileData 'ServiceWorkerScope' ''))
            continue
        }
        if ($choice -like 'HTTPS redirect:*') {
            Write-DeploymentInfo 'Emit HTTP to HTTPS redirect rules in generated web.config/.htaccess. Disable only for hosts that are served over plain HTTP.'
            $profileData['EnableHttpsRedirect'] = Read-DeploymentConfirm -Title 'Enable HTTP to HTTPS redirect?' -Default ([bool](Get-DeploymentValue $profileData 'EnableHttpsRedirect' $true))
            continue
        }
        if ($choice -eq 'Repeaters and API topology') {
            if (-not (Test-DeploymentHasKey $profileData 'Repeaters') -or $null -eq $profileData['Repeaters']) {
                $defaults = New-DeploymentProfileDefaults -WorkspaceRoot $WorkspaceRoot
                $profileData['Repeaters'] = $defaults['Repeaters']
            }
            Invoke-RepeatersEditor -RepeatersSection $profileData['Repeaters'] -ProjectRoot $projectRoot -PwaConfigurationPath $pwaPath -ProfileName $Name -NonInteractive:$NonInteractive
            continue
        }
        if ($choice -like 'Repeaters deployment transport:*') {
            if (-not (Test-DeploymentHasKey $profileData 'Repeaters') -or $null -eq $profileData['Repeaters']) {
                $profileData['Repeaters'] = [ordered]@{ ApiMode = 'Proxy'; Deploy = [ordered]@{ Transport = 'None' } }
            }
            if (-not (Test-DeploymentHasKey $profileData['Repeaters'] 'Deploy') -or $null -eq $profileData['Repeaters']['Deploy']) {
                $profileData['Repeaters']['Deploy'] = [ordered]@{ Transport = 'None' }
            }
            Invoke-DeploySettingsEditor `
                -Title ("Repeaters deployment transport ({0})" -f $Name) `
                -DeploySettings $profileData['Repeaters']['Deploy'] `
                -ProfileName $Name `
                -DefaultSecretName (Get-DeploymentDefaultSecretName -ProfileName $Name) `
                -NonInteractive:$NonInteractive
            continue
        }
        if ($choice -like 'APRS server deployment transport:*') {
            if (-not (Test-DeploymentHasKey $profileData 'AprsServer') -or $null -eq $profileData['AprsServer']) {
                $profileData['AprsServer'] = [ordered]@{ Deploy = [ordered]@{ Transport = 'None' } }
            }
            if (-not (Test-DeploymentHasKey $profileData['AprsServer'] 'Deploy') -or $null -eq $profileData['AprsServer']['Deploy']) {
                $profileData['AprsServer']['Deploy'] = [ordered]@{ Transport = 'None' }
            }
            Invoke-DeploySettingsEditor `
                -Title ("APRS server deployment transport ({0})" -f $Name) `
                -DeploySettings $profileData['AprsServer']['Deploy'] `
                -ProfileName $Name `
                -DefaultSecretName (Get-DeploymentDefaultSecretName -ProfileName $Name -Prefix 'aprs-') `
                -IsAprsServer `
                -NonInteractive:$NonInteractive
            continue
        }
    }
    }
    finally {
        Clear-DeploymentDraftContext
    }
}

function Remove-DeploymentSecretKeys {
    param($Value)

    if ($null -eq $Value) { return }
    if ($Value -is [System.Collections.IDictionary]) {
        foreach ($key in @($Value.Keys)) {
            if ([string]$key -match '^(Password|PlainPassword|PasswordPlain|GoogleMapsApiKey)$') {
                $Value.Remove($key)
            }
            else {
                Remove-DeploymentSecretKeys -Value $Value[$key]
            }
        }
        return
    }
    if ($Value -is [System.Collections.IEnumerable] -and -not ($Value -is [string])) {
        foreach ($item in $Value) { Remove-DeploymentSecretKeys -Value $item }
    }
}

function Select-DeploymentProfileTemplate {
    param(
        [Parameter(Mandatory)][string]$WorkspaceRoot,
        [switch]$NonInteractive
    )

    $settings = Read-DeploymentSettings
    $existingNames = @(Get-DeploymentProfileNames -Settings $settings)

    if ($existingNames.Count -eq 0) {
        $data = New-DeploymentProfileDefaults -WorkspaceRoot $WorkspaceRoot
        return [PSCustomObject]@{ Data = $data; FromScratch = $true }
    }

    while ($true) {
        $choice = Read-DeploymentMenuChoice -Title 'Start new profile from' -Choices @('Clone an existing profile...', 'Start from scratch') -Highlighted @('Start from scratch') -BackLabel '.. Cancel'
        if ($null -eq $choice) { return $null }

        $data = $null
        $fromScratch = $false
        if ($choice -eq 'Clone an existing profile...') {
            $cloneLabelToName = @{}
            $cloneChoices = @($existingNames | ForEach-Object {
                    $label = Get-DeploymentProfileMenuLabel -Name $_ -ProfileData (Get-DeploymentProfileDefinition -Settings $settings -Name $_)
                    $cloneLabelToName[$label] = $_
                    $label
                })
            $selectedLabel = Read-DeploymentMenuChoice -Title 'Clone from profile' -Choices $cloneChoices
            if ($null -eq $selectedLabel -or -not $cloneLabelToName.ContainsKey($selectedLabel)) { continue }
            $sourceName = $cloneLabelToName[$selectedLabel]
            $data = Copy-DeploymentValue -Value (Get-DeploymentProfileDefinition -Settings $settings -Name $sourceName)
            Remove-DeploymentSecretKeys -Value $data
        }
        else {
            $data = New-DeploymentProfileDefaults -WorkspaceRoot $WorkspaceRoot
            $fromScratch = $true
        }

        if ($null -eq $data) { continue }
        return [PSCustomObject]@{ Data = $data; FromScratch = $fromScratch }
    }
}

function Invoke-DeploymentProfileWizard {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$WorkspaceRoot,
        [switch]$NonInteractive
    )

    if (-not [Environment]::UserInteractive -or $NonInteractive) {
        throw 'Cannot prompt for deployment profile settings in a non-interactive session.'
    }
    if (-not (Test-DeploymentProfileName -Name $Name)) {
        throw ("Invalid deployment profile name '{0}': use a file-name-safe name." -f $Name)
    }

    $settings = Read-DeploymentSettings
    $existing = Get-DeploymentProfileDefinition -Settings $settings -Name $Name
    if ($null -ne $existing) {
        $confirmed = Read-DeploymentConfirm -Title ("Deployment profile '{0}' already exists. Edit it?" -f $Name) -Default $true
        if (-not $confirmed) { return $Name }
        return Invoke-DeploymentProfileEditor -Name $Name -ExistingProfile $existing -WorkspaceRoot $WorkspaceRoot -NonInteractive:$NonInteractive
    }

    $selection = Select-DeploymentProfileTemplate -WorkspaceRoot $WorkspaceRoot -NonInteractive:$NonInteractive
    if ($null -eq $selection) { return $null }

    return Invoke-DeploymentProfileEditor -Name $Name -ExistingProfile $selection.Data -CreateNew -GoStraightToWizard:$selection.FromScratch -WorkspaceRoot $WorkspaceRoot -NonInteractive:$NonInteractive
}

function Invoke-DeploymentProfileMenu {
    param(
        [string]$ActiveProfile,
        [Parameter(Mandatory)][string]$WorkspaceRoot,
        [switch]$NonInteractive
    )

    if (-not [Environment]::UserInteractive -or $NonInteractive) {
        throw 'Cannot show the deployment profile menu in a non-interactive session.'
    }

    $current = $ActiveProfile
    $settings = Read-DeploymentSettings
    if ([string]::IsNullOrWhiteSpace($current)) { $current = [string]$settings.DefaultProfile }

    while ($true) {
        $settings = Read-DeploymentSettings
        $names = @(Get-DeploymentProfileNames -Settings $settings)
        $defaultProfile = [string]$settings.DefaultProfile
        $labelToName = @{}
        $nameToLabel = @{}
        $choices = [System.Collections.Generic.List[string]]::new()
        foreach ($name in $names) {
            $label = Get-DeploymentProfileMenuLabel -Name $name -ProfileData (Get-DeploymentProfileDefinition -Settings $settings -Name $name)
            $labelToName[$label] = $name
            $nameToLabel[$name] = $label
            $choices.Add($label)
        }
        $choices.Add('+ New profile')
        $highlight = @()
        if (-not [string]::IsNullOrWhiteSpace($current) -and $nameToLabel.ContainsKey($current)) { $highlight += $nameToLabel[$current] }
        if (-not [string]::IsNullOrWhiteSpace($defaultProfile) -and $nameToLabel.ContainsKey($defaultProfile) -and $highlight -notcontains $nameToLabel[$defaultProfile]) { $highlight += $nameToLabel[$defaultProfile] }

        Write-DeploymentHeader 'Deployment profiles'
        GenXdev\Write-SpectreMarkupLine -Message ("[grey]Current: {0}   Default: {1}[/]" -f (ConvertTo-DeploymentMarkup $(if ($current) { $current } else { '(none)' })), (ConvertTo-DeploymentMarkup $(if ($defaultProfile) { $defaultProfile } else { '(none)' })))
        GenXdev\Write-SpectreLine

        $choice = Read-DeploymentMenuChoice -Title 'Select a deployment profile' -Choices @($choices.ToArray()) -Highlighted $highlight -BackLabel '.. Done'

        if ($null -eq $choice) { return $current }

        if ($choice -eq '+ New profile') {
            $newName = Read-DeploymentTextPrompt -Title 'New deployment profile name' -Default ''
            if ([string]::IsNullOrWhiteSpace($newName)) { continue }
            $newName = $newName.Trim()
            if (-not (Test-DeploymentProfileName -Name $newName)) {
                GenXdev\Write-SpectreMarkupLine -Message '[red]Profile names must be file-name-safe.[/]'
                continue
            }
            if (Test-DeploymentHasKey $settings.Profiles $newName) {
                GenXdev\Write-SpectreMarkupLine -Message ("[red]Profile '{0}' already exists.[/]" -f (ConvertTo-DeploymentMarkup $newName))
                continue
            }
            $saved = Invoke-DeploymentProfileWizard -Name $newName -WorkspaceRoot $WorkspaceRoot -NonInteractive:$NonInteractive
            if ($saved) {
                $current = $saved
                $settings = Read-DeploymentSettings
                if ([string]::IsNullOrWhiteSpace([string]$settings.DefaultProfile)) {
                    [void](Save-DeploymentSettings -Settings ([ordered]@{ DefaultProfile = $saved }))
                }
            }
            continue
        }

        $profileName = if ($labelToName.ContainsKey($choice)) { $labelToName[$choice] } else { $choice }
        $settings = Read-DeploymentSettings
        $profileData = Get-DeploymentProfileDefinition -Settings $settings -Name $profileName
        if ($null -eq $profileData) { continue }

        while ($true) {
            $actions = @(
                'Edit profile',
                'Manage repeaters',
                'Set as default',
                'Delete profile'
            )
            Write-DeploymentHeader ("Profile: {0}" -f $profileName)
            $action = Read-DeploymentMenuChoice -Title 'Choose an action' -Choices $actions -Highlighted @($(if ($defaultProfile -ieq $profileName) { 'Set as default' } else { '' }))
            if ($null -eq $action) { break }

            switch -Exact ($action) {
                'Edit profile' {
                    $saved = Invoke-DeploymentProfileEditor -Name $profileName -ExistingProfile $profileData -WorkspaceRoot $WorkspaceRoot -NonInteractive:$NonInteractive
                    if ($saved) { $current = $saved }
                    break
                }
                'Manage repeaters' {
                    [void](Invoke-DeploymentProfileEditor -Name $profileName -ExistingProfile $profileData -WorkspaceRoot $WorkspaceRoot -RepeatersOnly -NonInteractive:$NonInteractive)
                    break
                }
                'Set as default' {
                    [void](Save-DeploymentSettings -Settings ([ordered]@{ DefaultProfile = $profileName }))
                    $current = $profileName
                    GenXdev\Write-SpectreMarkupLine -Message ("[green]Default profile set to '{0}'.[/]" -f (ConvertTo-DeploymentMarkup $profileName))
                    break
                }
                'Delete profile' {
                    $confirmed = Read-DeploymentConfirm -Title ("Delete deployment profile '{0}'?" -f $profileName) -Default $false
                    if ($confirmed) {
                        $passwordSecret = ''
                        $repeaters = Get-DeploymentValue $profileData 'Repeaters' $null
                        $passwordSecret = [string](Get-DeploymentValue (Get-DeploymentValue $repeaters 'Deploy' $null) 'PasswordSecret' '')
                        if ([string]::IsNullOrWhiteSpace($passwordSecret)) {
                            $passwordSecret = Get-DeploymentDefaultSecretName -ProfileName $profileName
                        }
                        $mapsSecret = Get-DeploymentMapsKeySecretName -ProfileName $profileName
                        $clearPassword = Read-DeploymentConfirm -Title ("Also delete stored password secret '{0}'?" -f $passwordSecret) -Default $false
                        $clearMapsKey = $false
                        if (Test-Path -LiteralPath (Get-DeploymentSecretFilePath -SecretName $mapsSecret) -PathType Leaf) {
                            $clearMapsKey = Read-DeploymentConfirm -Title ("Also delete stored Google Maps API key secret '{0}'?" -f $mapsSecret) -Default $false
                        }
                        Remove-DeploymentProfileFile -Name $profileName
                        Remove-DeploymentProfileDraft -Name $profileName
                        $settings = Read-DeploymentSettings
                        $defaultProfile = [string]$settings.DefaultProfile
                        if ($defaultProfile -ieq $profileName) {
                            $remaining = @(Get-DeploymentProfileNames -Settings $settings)
                            $defaultProfile = if ($remaining.Count -gt 0) { $remaining[0] } else { $null }
                        }
                        [void](Save-DeploymentSettings -Settings ([ordered]@{ DefaultProfile = $defaultProfile }))
                        if ($clearPassword -and -not [string]::IsNullOrWhiteSpace($passwordSecret)) {
                            Remove-DeploymentSecret -SecretName $passwordSecret
                        }
                        if ($clearMapsKey) {
                            Remove-DeploymentSecret -SecretName $mapsSecret
                        }
                        GenXdev\Write-SpectreMarkupLine -Message ("[green]Deleted deployment profile '{0}'.[/]" -f (ConvertTo-DeploymentMarkup $profileName))
                    }
                    break
                }
            }
            break
        }
    }
}

Export-ModuleMember -Function @(
    'Get-DeploymentSolutionRoot',
    'Get-DeploymentSettingsPath',
    'Read-DeploymentSettings',
    'Save-DeploymentSettings',
    'ConvertTo-DeploymentPsd1Text',
    'ConvertTo-DeploymentTrailingSlash',
    'Resolve-DeploymentProfile',
    'Select-DeploymentProfileMenu',
    'Test-DeploymentProfileOptimized',
    'Get-DeploymentSecret',
    'Save-DeploymentSecret',
    'Remove-DeploymentSecret',
    'Test-DeploymentSecretAvailable',
    'Set-DeploymentVerboseState',
    'Write-DeploymentVerbose',
    'Get-DeploymentDefaultSecretName',
    'Get-DeploymentDefaultPwaConfigurationPath',
    'Get-DeploymentPwaConfigurationTemplatePath',
    'Get-DeploymentDefaultRepeatersRegistryPath',
    'Merge-DeploymentPwaConfiguration',
    'Write-DeploymentProjectConfigurations',
    'Invoke-DeploymentAprsServerOpenSshTransport',
    'Read-RepeatersRegistry',
    'Write-RepeatersRegistry',
    'New-DefaultRepeaterEndpoints',
    'Get-RepeaterTopologyDefaults',
    'Resolve-RepeatersPlan',
    'Write-RepeatersRuntimeConfig',
    'Assert-RepeatersDeploymentValid',
    'Get-DeploymentMetaOverrides',
    'Merge-CspOrigins',
    'Invoke-DeploymentTransport',
    'Invoke-DeploymentProfileWizard',
    'Invoke-DeploymentProfileMenu',
    'Invoke-DeploymentProfileEditor'
)
