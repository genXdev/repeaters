#requires -Version 7.0
<#
.SYNOPSIS
    Migrates legacy solution-root deployment profiles to project-local stores.
.DESCRIPTION
    Detects profiles, drafts, and DPAPI secrets under the legacy
    .private/deployment folder and converts them into the project-local
    stores for the repeaters and apiproxyserver projects. Existing project-local
    profiles, drafts, settings, and secret files are never overwritten.
#>
param (
    [Parameter(Mandatory = $true)]
    [string]$SolutionRoot
)

$ErrorActionPreference = 'Stop'

$solutionRootPath = [System.IO.Path]::GetFullPath($SolutionRoot)
$legacyRoot = Join-Path $solutionRootPath '.private/deployment'
$hasLegacyRoot = [System.IO.Directory]::Exists($legacyRoot)

$legacySettingsPath = Join-Path $legacyRoot 'deploy.settings.psd1'
$legacyProfilesDirectory = Join-Path $legacyRoot 'profiles'
$legacySecretsDirectory = Join-Path $legacyRoot 'secrets'
$legacyDraftsDirectory = Join-Path $legacyRoot 'drafts'

$mapsApiKeyPlaceholder = 'Enter-Your-GoogleMaps-API-Key-Here'

function Find-DictionaryKey {
    param($Table, [string]$Key)

    if ($null -eq $Table -or -not ($Table -is [System.Collections.IDictionary])) { return $null }
    foreach ($candidate in @($Table.Keys)) {
        if ([string]$candidate -ieq $Key) { return [string]$candidate }
    }
    return $null
}

function Get-DictionaryValue {
    param($Table, [string]$Key, $Default = $null)

    $found = Find-DictionaryKey $Table $Key
    if ($null -eq $found) { return $Default }
    $value = $Table[$found]
    if ($null -eq $value) { return $Default }
    return $value
}

function Copy-MigrationValue {
    param($Value)

    if ($null -eq $Value) { return $null }
    if ($Value -is [System.Collections.IDictionary]) {
        $copy = [ordered]@{}
        foreach ($key in @($Value.Keys)) {
            $copy[[string]$key] = Copy-MigrationValue -Value $Value[$key]
        }
        return ,$copy
    }
    if ($Value -is [string] -or $Value -is [System.ValueType]) { return $Value }
    if ($Value -is [System.Collections.IEnumerable]) {
        $items = [System.Collections.Generic.List[object]]::new()
        foreach ($item in $Value) {
            $items.Add((Copy-MigrationValue -Value $item))
        }
        return ,@($items.ToArray())
    }
    return $Value
}

function ConvertTo-MigrationPsd1Text {
    param($Value, [int]$Level = 0)

    $indent = '    ' * $Level
    $childIndent = '    ' * ($Level + 1)

    if ($null -eq $Value) { return '$null' }
    if ($Value -is [bool]) { return $(if ($Value) { '$true' } else { '$false' }) }
    if ($Value -is [string]) { return "'" + $Value.Replace("'", "''") + "'" }
    if ($Value -is [int] -or $Value -is [long] -or $Value -is [double] -or $Value -is [decimal]) {
        return [string]::Format([System.Globalization.CultureInfo]::InvariantCulture, '{0}', $Value)
    }

    if ($Value -is [System.Collections.IDictionary]) {
        if ($Value.Count -eq 0) { return '@{}' }
        $builder = [System.Text.StringBuilder]::new()
        [void]$builder.AppendLine('@{')
        foreach ($key in @($Value.Keys)) {
            $keyText = [string]$key
            if ($keyText -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
                $keyText = "'" + $keyText.Replace("'", "''") + "'"
            }
            $rendered = ConvertTo-MigrationPsd1Text -Value $Value[$key] -Level ($Level + 1)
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
            $renderedItems.Add((ConvertTo-MigrationPsd1Text -Value $item -Level ($Level + 1)))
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

function Write-MigrationFileIfMissing {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][string]$Content
    )

    if ([System.IO.File]::Exists($Path)) { return $false }
    Write-MigrationFileContent -Path $Path -Content $Content
    return $true
}

function Copy-MigrationSecretFileIfMissing {
    param(
        [Parameter(Mandatory = $true)][string]$SourcePath,
        [Parameter(Mandatory = $true)][string]$DestinationPath
    )

    if ([System.IO.File]::Exists($DestinationPath)) { return $false }
    $directory = [System.IO.Path]::GetDirectoryName($DestinationPath)
    if (-not [System.IO.Directory]::Exists($directory)) {
        [void][System.IO.Directory]::CreateDirectory($directory)
    }
    $temporaryPath = $DestinationPath + '.migrating-' + [guid]::NewGuid().ToString('N')
    try {
        [System.IO.File]::Copy($SourcePath, $temporaryPath, $true)
        [System.IO.File]::Move($temporaryPath, $DestinationPath)
        return $true
    }
    finally {
        if ([System.IO.File]::Exists($temporaryPath)) {
            [System.IO.File]::Delete($temporaryPath)
        }
    }
}

function Write-MigrationProtectedSecretIfMissing {
    param(
        [Parameter(Mandatory = $true)][string]$DestinationPath,
        [Parameter(Mandatory = $true)][string]$Plaintext
    )

    if ([System.IO.File]::Exists($DestinationPath)) { return $false }
    $secure = [System.Security.SecureString]::new()
    try {
        foreach ($character in $Plaintext.ToCharArray()) { $secure.AppendChar($character) }
        $secure.MakeReadOnly()
        $encrypted = ConvertFrom-SecureString -SecureString $secure
    }
    finally {
        $secure.Dispose()
    }
    return (Write-MigrationFileIfMissing -Path $DestinationPath -Content $encrypted)
}

function Test-LegacyProfileName {
    param([string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { return $false }
    if ($Name -eq '.' -or $Name -eq '..') { return $false }
    return $Name.IndexOfAny([System.IO.Path]::GetInvalidFileNameChars()) -lt 0
}

function Test-ProjectProfileName {
    param([string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { return $false }
    if ($Name.Length -gt 128) { return $false }
    if ($Name -eq '.' -or $Name -eq '..') { return $false }
    if ($Name.EndsWith('.') -or $Name.EndsWith(' ')) { return $false }
    return $Name.IndexOfAny([System.IO.Path]::GetInvalidFileNameChars()) -lt 0
}

function ConvertTo-SecretPathPart {
    param([string]$Value)

    $builder = [System.Text.StringBuilder]::new()
    foreach ($character in (($Value ?? '').ToLowerInvariant()).ToCharArray()) {
        if (($character -ge 'a' -and $character -le 'z') -or
            ($character -ge '0' -and $character -le '9') -or
            $character -eq '.' -or $character -eq '-' -or $character -eq '_') {
            [void]$builder.Append($character)
            continue
        }
        foreach ($byte in [System.Text.Encoding]::UTF8.GetBytes($character.ToString())) {
            [void]$builder.Append('%').Append($byte.ToString('x2', [System.Globalization.CultureInfo]::InvariantCulture))
        }
    }
    return $builder.ToString()
}

function Get-LegacyDefaultSecretName {
    param([string]$ProfileName, [string]$Prefix = 'repeaters-')

    $normalized = ([string]$ProfileName).ToLowerInvariant() -replace '[^a-z0-9._-]+', '-'
    return $Prefix + $normalized
}

function Get-LegacyMapsSecretName {
    param([string]$ProfileName)

    return Get-LegacyDefaultSecretName -ProfileName $ProfileName -Prefix 'maps-'
}

function Get-ProjectSecretPath {
    param(
        [Parameter(Mandatory = $true)]$Project,
        [Parameter(Mandatory = $true)][string]$ProfileName,
        [Parameter(Mandatory = $true)][string]$Key
    )

    $fileName = (ConvertTo-SecretPathPart $ProfileName) + '-' + (ConvertTo-SecretPathPart $Key) + '.dpapi'
    return Join-Path (Join-Path $Project.PrivateRoot 'secrets') $fileName
}

function Get-ExistingProfileMap {
    param([string]$Directory)

    $map = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    if ([System.IO.Directory]::Exists($Directory)) {
        foreach ($file in [System.IO.Directory]::GetFiles($Directory, '*.psd1')) {
            $name = [System.IO.Path]::GetFileNameWithoutExtension($file)
            if ($name -and -not $map.ContainsKey($name)) { $map[$name] = $file }
        }
    }
    return ,$map
}

function Convert-LegacyTransport {
    param(
        $DeploySettings,
        [bool]$DefaultMirror,
        [bool]$IsAprsServer,
        [bool]$CarryFilePatterns
    )

    $rawTransport = [string](Get-DictionaryValue $DeploySettings 'Transport' 'None')
    if ([string]::IsNullOrWhiteSpace($rawTransport)) { $rawTransport = 'None' }

    $transport = switch ($rawTransport.ToLowerInvariant()) {
        'none' { 'None' }
        'local' { 'Local' }
        'sftp' { 'OpenSsh' }
        'openssh' { 'OpenSsh' }
        'custom' { 'Custom' }
        default { [string]$rawTransport }
    }

    $result = [ordered]@{ Transport = $transport }
    if ($DeploySettings -isnot [System.Collections.IDictionary]) { return ,$result }

    $mirrorValue = Get-DictionaryValue $DeploySettings 'Mirror' $DefaultMirror
    $mirror = [bool]$mirrorValue
    if ($IsAprsServer -and $transport -ieq 'OpenSsh') { $mirror = $false }

    switch ($transport.ToLowerInvariant()) {
        'local' {
            $branch = [ordered]@{
                LocalPath = [string](Get-DictionaryValue $DeploySettings 'LocalPath' '')
                Mirror    = $mirror
            }
            if ($CarryFilePatterns) {
                Add-LegacyFilePatterns -Source $DeploySettings -Target $branch
            }
            $result['Local'] = $branch
        }
        'openssh' {
            $identityKey = Find-DictionaryKey $DeploySettings 'IdentityFile'
            $identityFile = if ($null -ne $identityKey) { [string]$DeploySettings[$identityKey] } else { '' }
            if ([string]::IsNullOrWhiteSpace($identityFile)) { $identityFile = $null }

            $portValue = [int](Get-DictionaryValue $DeploySettings 'Port' 22)
            $branch = [ordered]@{
                Server       = [string](Get-DictionaryValue $DeploySettings 'Server' '')
                Port         = $portValue
                UserName     = [string](Get-DictionaryValue $DeploySettings 'UserName' '')
                RemotePath   = [string](Get-DictionaryValue $DeploySettings 'RemotePath' '')
                IdentityFile = $identityFile
                Mirror       = $mirror
            }
            if ($CarryFilePatterns) {
                Add-LegacyFilePatterns -Source $DeploySettings -Target $branch
            }
            $result['OpenSsh'] = $branch
        }
        'custom' {
            $argumentsKey = Find-DictionaryKey $DeploySettings 'Arguments'
            $arguments = if ($null -ne $argumentsKey) { [string]$DeploySettings[$argumentsKey] } else { '' }
            if ([string]::IsNullOrWhiteSpace($arguments)) { $arguments = $null }

            $branch = [ordered]@{
                Script    = [string](Get-DictionaryValue $DeploySettings 'Script' '')
                Arguments = $arguments
                Mirror    = $mirror
            }
            if ($CarryFilePatterns) {
                Add-LegacyFilePatterns -Source $DeploySettings -Target $branch
            }
            $result['Custom'] = $branch
        }
    }

    return ,$result
}

function Add-LegacyFilePatterns {
    param($Source, $Target)

    foreach ($field in @('Exclude', 'Preserve')) {
        $key = Find-DictionaryKey $Source $field
        if ($null -eq $key) { continue }
        $values = Copy-MigrationValue -Value $Source[$key]
        $filtered = @($values | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) } | ForEach-Object { [string]$_ })
        if ($filtered.Count -gt 0) {
            $Target[$field] = $filtered
        }
    }
}

function Get-LegacyOptimizedValue {
    param($OldProfile)

    $optimizedKey = Find-DictionaryKey $OldProfile 'Optimized'
    if ($null -ne $optimizedKey) {
        return [bool]$OldProfile[$optimizedKey]
    }
    $buildModeKey = Find-DictionaryKey $OldProfile 'BuildMode'
    if ($null -ne $buildModeKey) {
        return ([string]$OldProfile[$buildModeKey] -ine 'UnOptimized')
    }
    return $true
}

function Copy-LegacySiteSettings {
    param($OldProfile, $Target)

    $keys = @('SiteUrl', 'EnableHttpsRedirect', 'WwwRedirect', 'CspOptimized', 'CspUnoptimized',
        'CspOrigins', 'AssociatedWebAppsOptimized', 'AssociatedWebAppsUnoptimized', 'ReverseProxyEndpoints')
    foreach ($key in $keys) {
        $found = Find-DictionaryKey $OldProfile $key
        if ($null -eq $found) { continue }
        $value = $OldProfile[$found]
        if ($key -in @('EnableHttpsRedirect', 'WwwRedirect')) {
            $Target[$key] = [bool]$value
        }
        else {
            $Target[$key] = Copy-MigrationValue -Value $value
        }
    }

    foreach ($key in @('VirtualDir', 'ServiceWorkerScope')) {
        $found = Find-DictionaryKey $OldProfile $key
        if ($null -eq $found) { continue }
        $value = $OldProfile[$found]
        $Target[$key] = if ([string]::IsNullOrWhiteSpace([string]$value)) { $null } else { [string]$value }
    }

    $robotsKey = Find-DictionaryKey $OldProfile 'Robots'
    if ($null -ne $robotsKey -and $OldProfile[$robotsKey] -is [System.Collections.IDictionary]) {
        $robots = $OldProfile[$robotsKey]
        $robotSettings = [ordered]@{}
        foreach ($field in @('Index', 'Follow')) {
            $robotField = Find-DictionaryKey $robots $field
            if ($null -ne $robotField) { $robotSettings[$field] = [bool]$robots[$robotField] }
        }
        $Target['Robots'] = $robotSettings
    }
}

function Get-RepeaterTopologyAprsBaseUrl {
    param($Value)

    if ($Value -isnot [System.Collections.IDictionary]) { return $null }
    $enabled = [bool](Get-DictionaryValue $Value 'Enabled' $true)
    if (-not $enabled) { return $null }
    $field = Get-DictionaryValue $Value 'AprsBaseUrl' $null
    if ([string]::IsNullOrWhiteSpace([string]$field)) { return $null }
    return [string]$field
}

function Convert-RepeaterTopologyValue {
    param($Value)

    if ($null -eq $Value) { return $null }
    if ($Value -is [bool]) {
        if ($Value) { return ,([ordered]@{}) }
        return $null
    }
    if ($Value -is [System.Collections.IDictionary]) {
        $enabled = [bool](Get-DictionaryValue $Value 'Enabled' $true)
        if (-not $enabled) { return $null }
        $entry = [ordered]@{}
        foreach ($field in @('LocalApiProxyPrefix', 'UpstreamOrigin')) {
            $found = Find-DictionaryKey $Value $field
            if ($null -eq $found) { continue }
            $fieldValue = $Value[$found]
            if ($field -eq 'LocalApiProxyPrefix' -and [string]::IsNullOrWhiteSpace([string]$fieldValue)) {
                $entry[$field] = $null
            }
            else {
                $entry[$field] = Copy-MigrationValue -Value $fieldValue
            }
        }
        $endpointsKey = Find-DictionaryKey $Value 'Endpoints'
        if ($null -ne $endpointsKey -and $Value[$endpointsKey] -is [System.Collections.IDictionary]) {
            $entry['Endpoints'] = Copy-MigrationValue -Value $Value[$endpointsKey]
        }
        return ,$entry
    }
    return ,([ordered]@{})
}

function Convert-RepeatersSection {
    param($OldRepeatersSection, $RepeaterKeyMap)

    if ($OldRepeatersSection -isnot [System.Collections.IDictionary]) { return $null }

    $result = [ordered]@{}
    $apiModeKey = Find-DictionaryKey $OldRepeatersSection 'ApiMode'
    if ($null -ne $apiModeKey) { $result['ApiMode'] = [string]$OldRepeatersSection[$apiModeKey] }
    $defaultIdKey = Find-DictionaryKey $OldRepeatersSection 'DefaultRepeaterId'
    if ($null -ne $defaultIdKey) { $result['DefaultRepeaterId'] = [string]$OldRepeatersSection[$defaultIdKey] }

    $aprKey = Find-DictionaryKey $OldRepeatersSection 'AprsBaseUrl'
    $hasSharedAprsBaseKey = $null -ne $aprKey
    $sharedAprsBase = $null
    if ($hasSharedAprsBaseKey) {
        $aprValue = $OldRepeatersSection[$aprKey]
        if (-not [string]::IsNullOrWhiteSpace([string]$aprValue)) {
            $sharedAprsBase = [string]$aprValue
        }
    }
    $foundLegacyAprsKey = $false

    $entriesKey = Find-DictionaryKey $OldRepeatersSection 'Entries'
    $entries = if ($null -ne $entriesKey) { $OldRepeatersSection[$entriesKey] } else { $null }
    if ($entries -is [System.Collections.IDictionary]) {
        foreach ($oldKey in @($entries.Keys)) {
            $keyText = [string]$oldKey
            $canonicalKey = if ($RepeaterKeyMap.ContainsKey($keyText)) { $RepeaterKeyMap[$keyText] } else { $keyText }
            $oldValue = $entries[$oldKey]
            if (-not $hasSharedAprsBaseKey -and $oldValue -is [System.Collections.IDictionary] -and
                $null -ne (Find-DictionaryKey $oldValue 'AprsBaseUrl')) {
                $foundLegacyAprsKey = $true
                $candidate = Get-RepeaterTopologyAprsBaseUrl -Value $oldValue
                if ([string]::IsNullOrWhiteSpace($sharedAprsBase) -and
                    -not [string]::IsNullOrWhiteSpace($candidate)) {
                    $sharedAprsBase = $candidate
                }
            }
            $result[$canonicalKey] = Convert-RepeaterTopologyValue -Value $oldValue
        }
    }
    else {
        foreach ($key in @($OldRepeatersSection.Keys)) {
            $keyText = [string]$key
            if ($keyText -in @('ApiMode', 'DefaultRepeaterId', 'AprsBaseUrl', 'Entries', 'ExtraRepeaters', 'Deploy', 'GoogleMapsApiKey', 'MapsApiKey')) { continue }
            $canonicalKey = if ($RepeaterKeyMap.ContainsKey($keyText)) { $RepeaterKeyMap[$keyText] } else { $keyText }
            $oldValue = $OldRepeatersSection[$key]
            if (-not $hasSharedAprsBaseKey -and $oldValue -is [System.Collections.IDictionary] -and
                $null -ne (Find-DictionaryKey $oldValue 'AprsBaseUrl')) {
                $foundLegacyAprsKey = $true
                $candidate = Get-RepeaterTopologyAprsBaseUrl -Value $oldValue
                if ([string]::IsNullOrWhiteSpace($sharedAprsBase) -and
                    -not [string]::IsNullOrWhiteSpace($candidate)) {
                    $sharedAprsBase = $candidate
                }
            }
            $result[$canonicalKey] = Convert-RepeaterTopologyValue -Value $oldValue
        }
    }

    if (-not $hasSharedAprsBaseKey -and $foundLegacyAprsKey) {
        $hasSharedAprsBaseKey = $true
    }
    if ($hasSharedAprsBaseKey) {
        $result['AprsBaseUrl'] = if ([string]::IsNullOrWhiteSpace($sharedAprsBase)) { $null } else { $sharedAprsBase }
    }

    $extraKey = Find-DictionaryKey $OldRepeatersSection 'ExtraRepeaters'
    if ($null -ne $extraKey -and $null -ne $OldRepeatersSection[$extraKey]) {
        $result['ExtraRepeaters'] = Copy-MigrationValue -Value $OldRepeatersSection[$extraKey]
    }

    return ,$result
}

function Convert-RepeatersProfileSettings {
    param($OldProfile, $RepeaterKeyMap)

    $settings = [ordered]@{}
    $repeatersKey = Find-DictionaryKey $OldProfile 'Repeaters'
    $oldRepeaters = if ($null -ne $repeatersKey) { $OldProfile[$repeatersKey] } else { $null }
    $deployKey = if ($oldRepeaters -is [System.Collections.IDictionary]) { Find-DictionaryKey $oldRepeaters 'Deploy' } else { $null }
    $oldDeploy = if ($null -ne $deployKey) { $oldRepeaters[$deployKey] } else { $null }

    $transport = Convert-LegacyTransport -DeploySettings $oldDeploy -DefaultMirror $true -IsAprsServer $false -CarryFilePatterns $true
    foreach ($key in @($transport.Keys)) { $settings[$key] = $transport[$key] }

    $settings['Cloudflare'] = $null
    $settings['Optimized'] = Get-LegacyOptimizedValue -OldProfile $OldProfile
    $settings['MapProvider'] = 'OpenFreeMap'
    Copy-LegacySiteSettings -OldProfile $OldProfile -Target $settings

    if ($oldRepeaters -is [System.Collections.IDictionary]) {
        $settings['Repeaters'] = Convert-RepeatersSection -OldRepeatersSection $oldRepeaters -RepeaterKeyMap $RepeaterKeyMap
    }

    return ,$settings
}

function Convert-AprsProfileSettings {
    param($OldProfile)

    $settings = [ordered]@{}
    $aprsKey = Find-DictionaryKey $OldProfile 'AprsServer'
    $oldAprs = if ($null -ne $aprsKey) { $OldProfile[$aprsKey] } else { $null }
    $deployKey = if ($oldAprs -is [System.Collections.IDictionary]) { Find-DictionaryKey $oldAprs 'Deploy' } else { $null }
    $oldDeploy = if ($null -ne $deployKey) { $oldAprs[$deployKey] } else { $null }

    $transport = Convert-LegacyTransport -DeploySettings $oldDeploy -DefaultMirror $false -IsAprsServer $true -CarryFilePatterns $false
    foreach ($key in @($transport.Keys)) { $settings[$key] = $transport[$key] }

    $settings['Cloudflare'] = $null
    $settings['Optimized'] = Get-LegacyOptimizedValue -OldProfile $OldProfile
    return ,$settings
}

function Test-MigrationSettingsProfile {
    param($ProfileData)

    if ($ProfileData -isnot [System.Collections.IDictionary]) { return $false }
    $settingsKey = Find-DictionaryKey $ProfileData 'Settings'
    return ($null -ne $settingsKey -and $ProfileData[$settingsKey] -is [System.Collections.IDictionary])
}

function Resolve-MigrationMapsKeyValue {
    param($Value, [string]$ProfileName = '')

    if ($null -eq $Value) { return $null }
    if ($Value -is [System.Collections.IDictionary]) {
        $envKey = [string](Get-DictionaryValue $Value 'EnvVar' '')
        $envName = $envKey.Trim()
        if ([string]::IsNullOrWhiteSpace($envName)) { return $null }
        $resolved = [Environment]::GetEnvironmentVariable($envName)
        if ([string]::IsNullOrWhiteSpace($resolved) -or $resolved.Trim() -eq $mapsApiKeyPlaceholder) {
            if (-not [string]::IsNullOrWhiteSpace($ProfileName)) {
                Write-Warning "Legacy deployment profile '$ProfileName' stored GoogleMapsApiKey in environment variable '$envName', which is not set; no DPAPI secret was created for it."
            }
            return $null
        }
        return $resolved.Trim()
    }
    if ($Value -is [string] -or $Value -is [System.ValueType]) {
        $text = [string]$Value
        if ([string]::IsNullOrWhiteSpace($text) -or $text.Trim() -eq $mapsApiKeyPlaceholder) { return $null }
        return $text.Trim()
    }
    return $null
}

function Get-LegacyPlaintextMapsKey {
    param($OldProfile, [string]$ProfileName = '')

    if ($OldProfile -isnot [System.Collections.IDictionary]) { return $null }
    $containers = [System.Collections.Generic.List[object]]::new()
    $containers.Add($OldProfile)
    $settingsKey = Find-DictionaryKey $OldProfile 'Settings'
    if ($null -ne $settingsKey -and $OldProfile[$settingsKey] -is [System.Collections.IDictionary]) {
        $containers.Add($OldProfile[$settingsKey])
    }

    foreach ($container in $containers) {
        foreach ($key in @('GoogleMapsApiKey', 'MapsApiKey')) {
            $found = Find-DictionaryKey $container $key
            if ($null -ne $found) {
                $resolved = Resolve-MigrationMapsKeyValue -Value $container[$found] -ProfileName $ProfileName
                if ($null -ne $resolved) { return $resolved }
            }
        }

        $repeaters = Get-DictionaryValue $container 'Repeaters' $null
        if ($repeaters -isnot [System.Collections.IDictionary]) { continue }
        foreach ($key in @('GoogleMapsApiKey', 'MapsApiKey')) {
            $found = Find-DictionaryKey $repeaters $key
            if ($null -ne $found) {
                $resolved = Resolve-MigrationMapsKeyValue -Value $repeaters[$found] -ProfileName $ProfileName
                if ($null -ne $resolved) { return $resolved }
            }
        }

        $entries = [System.Collections.Generic.List[object]]::new()
        $entryMap = Get-DictionaryValue $repeaters 'Entries' $null
        if ($entryMap -is [System.Collections.IDictionary]) {
            foreach ($entryValue in @($entryMap.Values)) { $entries.Add($entryValue) }
        }
        $extraRepeaters = Get-DictionaryValue $repeaters 'ExtraRepeaters' $null
        if ($extraRepeaters -is [System.Collections.IEnumerable] -and
            $extraRepeaters -isnot [System.Collections.IDictionary] -and
            $extraRepeaters -isnot [string]) {
            foreach ($entryValue in @($extraRepeaters)) { $entries.Add($entryValue) }
        }
        foreach ($entry in $entries) {
            if ($entry -isnot [System.Collections.IDictionary]) { continue }
            foreach ($key in @('GoogleMapsApiKey', 'MapsApiKey')) {
                $found = Find-DictionaryKey $entry $key
                if ($null -ne $found) {
                    $resolved = Resolve-MigrationMapsKeyValue -Value $entry[$found] -ProfileName $ProfileName
                    if ($null -ne $resolved) { return $resolved }
                }
            }
        }
    }
    return $null
}

function Remove-MigrationMapsKeyFields {
    param($Container)

    if ($Container -isnot [System.Collections.IDictionary]) { return $false }
    $changed = $false
    foreach ($key in @('GoogleMapsApiKey', 'MapsApiKey')) {
        $found = Find-DictionaryKey $Container $key
        if ($null -ne $found) {
            $Container.Remove($found)
            $changed = $true
        }
    }

    $repeaters = Get-DictionaryValue $Container 'Repeaters' $null
    if ($repeaters -isnot [System.Collections.IDictionary]) { return $changed }
    foreach ($key in @('GoogleMapsApiKey', 'MapsApiKey')) {
        $found = Find-DictionaryKey $repeaters $key
        if ($null -ne $found) {
            $repeaters.Remove($found)
            $changed = $true
        }
    }
    $entryMap = Get-DictionaryValue $repeaters 'Entries' $null
    if ($entryMap -is [System.Collections.IDictionary]) {
        foreach ($entry in @($entryMap.Values)) {
            if ($entry -isnot [System.Collections.IDictionary]) { continue }
            foreach ($key in @('GoogleMapsApiKey', 'MapsApiKey')) {
                $found = Find-DictionaryKey $entry $key
                if ($null -ne $found) {
                    $entry.Remove($found)
                    $changed = $true
                }
            }
        }
    }
    return $changed
}

function Get-LegacyDeploySection {
    param($OldProfile, [string]$SectionName)

    $sectionKey = Find-DictionaryKey $OldProfile $SectionName
    if ($null -eq $sectionKey -or $OldProfile[$sectionKey] -isnot [System.Collections.IDictionary]) { return $null }
    $section = $OldProfile[$sectionKey]
    $deployKey = Find-DictionaryKey $section 'Deploy'
    if ($null -eq $deployKey -or $section[$deployKey] -isnot [System.Collections.IDictionary]) { return $null }
    return ,$section[$deployKey]
}

function Get-LegacyPasswordSecretName {
    param($OldProfile, [string]$SectionName, [string]$ProfileName)

    $deploy = Get-LegacyDeploySection -OldProfile $OldProfile -SectionName $SectionName
    if ($null -eq $deploy) { return $null }
    $value = [string](Get-DictionaryValue $deploy 'PasswordSecret' '')
    if (-not [string]::IsNullOrWhiteSpace($value)) { return $value }

    $transport = [string](Get-DictionaryValue $deploy 'Transport' 'None')
    if ($transport -ieq 'Sftp') {
        $prefix = if ($SectionName -ieq 'AprsServer') { 'aprs-' } else { 'repeaters-' }
        return Get-LegacyDefaultSecretName -ProfileName $ProfileName -Prefix $prefix
    }
    return $null
}

$repeaterKeyMap = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$registryTemplatePath = Join-Path $solutionRootPath 'projects/repeaters/.defaults-config/repeaters.json'
if ([System.IO.File]::Exists($registryTemplatePath)) {
    $template = Get-Content -LiteralPath $registryTemplatePath -Raw | ConvertFrom-Json -AsHashtable -Depth 100
    foreach ($entry in @(Get-DictionaryValue $template 'repeaters' @())) {
        if ($entry -isnot [System.Collections.IDictionary]) { continue }
        $id = [string](Get-DictionaryValue $entry 'id' '')
        if ([string]::IsNullOrWhiteSpace($id)) { continue }
        $callsign = [string](Get-DictionaryValue $entry 'callsign' '')
        $name = [string](Get-DictionaryValue $entry 'name' '')
        $canonicalKey = if (-not [string]::IsNullOrWhiteSpace($callsign)) { $callsign }
            elseif (-not [string]::IsNullOrWhiteSpace($name)) { $name }
            else { $id }
        foreach ($alias in @($id, $callsign, $name, $canonicalKey)) {
            if (-not [string]::IsNullOrWhiteSpace($alias) -and -not $repeaterKeyMap.ContainsKey($alias)) {
                $repeaterKeyMap[$alias] = $canonicalKey
            }
        }
    }
}

$legacyDefaultProfile = $null
$inlineProfiles = $null
if ([System.IO.File]::Exists($legacySettingsPath)) {
    try {
        $loadedSettings = Import-PowerShellDataFile -LiteralPath $legacySettingsPath -ErrorAction Stop
    }
    catch {
        throw "Legacy deployment settings '$legacySettingsPath' could not be read: $($_.Exception.Message)"
    }
    if ($loadedSettings -is [System.Collections.IDictionary]) {
        $defaultKey = Find-DictionaryKey $loadedSettings 'DefaultProfile'
        if ($null -ne $defaultKey -and $null -ne $loadedSettings[$defaultKey]) {
            $legacyDefaultProfile = [string]$loadedSettings[$defaultKey]
        }
        $profilesKey = Find-DictionaryKey $loadedSettings 'Profiles'
        if ($null -ne $profilesKey -and $loadedSettings[$profilesKey] -is [System.Collections.IDictionary]) {
            $inlineProfiles = $loadedSettings[$profilesKey]
        }
    }
}

$hasUnmigratedLegacyData = $false
$profileMap = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::OrdinalIgnoreCase)
if ([System.IO.Directory]::Exists($legacyProfilesDirectory)) {
    foreach ($file in ([System.IO.Directory]::GetFiles($legacyProfilesDirectory, '*.psd1') | Sort-Object)) {
        $baseName = [System.IO.Path]::GetFileNameWithoutExtension($file)
        if (-not (Test-LegacyProfileName $baseName)) {
            Write-Warning "Legacy deployment profile file '$file' has an invalid profile name; leaving it unmigrated."
            $hasUnmigratedLegacyData = $true
            continue
        }
        try {
            $profileData = Import-PowerShellDataFile -LiteralPath $file -ErrorAction Stop
        }
        catch {
            Write-Warning "Ignoring invalid legacy deployment profile '$file': $($_.Exception.Message)"
            $hasUnmigratedLegacyData = $true
            continue
        }
        if ($profileData -isnot [System.Collections.IDictionary]) {
            Write-Warning "Ignoring invalid legacy deployment profile '$file'."
            $hasUnmigratedLegacyData = $true
            continue
        }

        $nestedProfilesKey = Find-DictionaryKey $profileData 'Profiles'
        if ($null -ne $nestedProfilesKey -and $profileData[$nestedProfilesKey] -is [System.Collections.IDictionary]) {
            foreach ($nestedName in @($profileData[$nestedProfilesKey].Keys | Sort-Object)) {
                $nestedNameText = [string]$nestedName
                if (-not (Test-LegacyProfileName $nestedNameText)) {
                    Write-Warning "Legacy deployment profile '$nestedNameText' in '$file' has an invalid profile name; leaving it unmigrated."
                    $hasUnmigratedLegacyData = $true
                    continue
                }
                $nestedData = $profileData[$nestedProfilesKey][$nestedName]
                if ($nestedData -isnot [System.Collections.IDictionary]) {
                    Write-Warning "Ignoring invalid legacy deployment profile '$nestedNameText' in '$file'."
                    $hasUnmigratedLegacyData = $true
                    continue
                }
                if (-not $profileMap.ContainsKey($nestedNameText)) {
                    $profileMap[$nestedNameText] = [PSCustomObject]@{ Name = $nestedNameText; Data = $nestedData }
                }
            }
        }
        else {
            if (-not $profileMap.ContainsKey($baseName)) {
                $profileMap[$baseName] = [PSCustomObject]@{ Name = $baseName; Data = $profileData }
            }
        }
    }
}

if ($null -ne $inlineProfiles) {
    foreach ($inlineName in @($inlineProfiles.Keys | Sort-Object)) {
        $inlineNameText = [string]$inlineName
        if (-not (Test-LegacyProfileName $inlineNameText)) {
            Write-Warning "Legacy inline deployment profile '$inlineNameText' has an invalid profile name; leaving it unmigrated."
            $hasUnmigratedLegacyData = $true
            continue
        }
        if ($profileMap.ContainsKey($inlineNameText)) { continue }
        $inlineData = $inlineProfiles[$inlineName]
        if ($inlineData -isnot [System.Collections.IDictionary]) {
            Write-Warning "Ignoring invalid legacy inline deployment profile '$inlineNameText'."
            $hasUnmigratedLegacyData = $true
            continue
        }
        $profileMap[$inlineNameText] = [PSCustomObject]@{ Name = $inlineNameText; Data = $inlineData }
    }
}

$legacyDrafts = [System.Collections.Generic.List[object]]::new()
if ([System.IO.Directory]::Exists($legacyDraftsDirectory)) {
    foreach ($file in ([System.IO.Directory]::GetFiles($legacyDraftsDirectory, '*.psd1') | Sort-Object)) {
        $baseName = [System.IO.Path]::GetFileNameWithoutExtension($file)
        if (-not (Test-LegacyProfileName $baseName)) {
            Write-Warning "Legacy deployment draft '$file' has an invalid profile name; leaving it unmigrated."
            $hasUnmigratedLegacyData = $true
            continue
        }
        try {
            $draftData = Import-PowerShellDataFile -LiteralPath $file -ErrorAction Stop
        }
        catch {
            Write-Warning "Ignoring invalid legacy deployment draft '$file': $($_.Exception.Message)"
            $hasUnmigratedLegacyData = $true
            continue
        }
        if ($draftData -isnot [System.Collections.IDictionary]) {
            Write-Warning "Ignoring invalid legacy deployment draft '$file'."
            $hasUnmigratedLegacyData = $true
            continue
        }
        $legacyDrafts.Add([PSCustomObject]@{ Name = $baseName; Data = $draftData })
    }
}

$secretFiles = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::OrdinalIgnoreCase)
if ([System.IO.Directory]::Exists($legacySecretsDirectory)) {
    foreach ($file in [System.IO.Directory]::GetFiles($legacySecretsDirectory, '*.dpapi')) {
        $secretName = [System.IO.Path]::GetFileNameWithoutExtension($file)
        if ($secretName -and -not $secretFiles.ContainsKey($secretName)) {
            $secretFiles[$secretName] = $file
        }
    }
}
$handledSecretNames = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)

$projects = @(
    [PSCustomObject]@{
        Name                   = 'repeaters'
        ProjectRoot            = Join-Path $solutionRootPath 'projects/repeaters'
        PrivateRoot            = Join-Path $solutionRootPath 'projects/repeaters/.private/deployment'
        ExistingProfiles       = $null
        ExistingDrafts         = $null
        FinalProfileNames      = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    },
    [PSCustomObject]@{
        Name                   = 'apiproxyserver'
        ProjectRoot            = Join-Path $solutionRootPath 'projects/apiproxyserver'
        PrivateRoot            = Join-Path $solutionRootPath 'projects/apiproxyserver/.private/deployment'
        ExistingProfiles       = $null
        ExistingDrafts         = $null
        FinalProfileNames      = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    }
)

foreach ($project in $projects) {
    $project.ExistingProfiles = Get-ExistingProfileMap -Directory (Join-Path $project.PrivateRoot 'profiles')
    $project.ExistingDrafts = Get-ExistingProfileMap -Directory (Join-Path $project.PrivateRoot 'drafts')
    foreach ($existingName in @($project.ExistingProfiles.Keys)) {
        $project.FinalProfileNames[$existingName] = $existingName
    }
}

$writtenProfileCount = 0
$skippedExistingProfileCount = 0
$writtenDraftCount = 0
$writtenSecretCount = 0

foreach ($project in $projects) {
    $projectProfilesDirectory = Join-Path $project.PrivateRoot 'profiles'
    $projectDraftsDirectory = Join-Path $project.PrivateRoot 'drafts'
    $projectSettingsPath = Join-Path $project.PrivateRoot 'deploy.settings.psd1'

    if ([System.IO.File]::Exists($projectSettingsPath)) {
        try {
            $projectSettings = Import-PowerShellDataFile -LiteralPath $projectSettingsPath -ErrorAction Stop
        }
        catch {
            Write-Warning "Existing project deployment settings '$projectSettingsPath' could not be read: $($_.Exception.Message)"
            $projectSettings = $null
        }
        if ($projectSettings -is [System.Collections.IDictionary]) {
            $inlineProjectProfilesKey = Find-DictionaryKey $projectSettings 'Profiles'
            if ($null -ne $inlineProjectProfilesKey -and
                $projectSettings[$inlineProjectProfilesKey] -is [System.Collections.IDictionary] -and
                $projectSettings[$inlineProjectProfilesKey].Count -gt 0) {
                $inlineProjectProfiles = $projectSettings[$inlineProjectProfilesKey]
                $convertedAnyInlineProfile = $false
                foreach ($inlineName in @($inlineProjectProfiles.Keys | Sort-Object)) {
                    $inlineNameText = [string]$inlineName
                    if (-not (Test-ProjectProfileName $inlineNameText)) {
                        Write-Warning "Legacy project inline deployment profile '$inlineNameText' in '$projectSettingsPath' has an invalid profile name; leaving it unmigrated."
                        continue
                    }
                    $inlineData = $inlineProjectProfiles[$inlineName]
                    if ($inlineData -isnot [System.Collections.IDictionary]) {
                        Write-Warning "Ignoring invalid legacy project inline deployment profile '$inlineNameText' in '$projectSettingsPath'."
                        continue
                    }
                    try {
                        if ($project.Name -eq 'repeaters') {
                            $inlineConverted = Convert-RepeatersProfileSettings -OldProfile $inlineData -RepeaterKeyMap $repeaterKeyMap
                            $inlineLegacyKey = Get-LegacyPlaintextMapsKey -OldProfile $inlineData -ProfileName $inlineNameText
                            if ($null -ne $inlineLegacyKey) {
                                $destination = Get-ProjectSecretPath -Project $project -ProfileName $inlineNameText -Key 'MapsApiKey'
                                if (Write-MigrationProtectedSecretIfMissing -DestinationPath $destination -Plaintext $inlineLegacyKey) {
                                    $writtenSecretCount++
                                }
                            }
                        }
                        else {
                            $inlineConverted = Convert-AprsProfileSettings -OldProfile $inlineData
                        }
                    }
                    catch {
                        Write-Warning "Legacy project inline deployment profile '$inlineNameText' could not be converted: $($_.Exception.Message)"
                        continue
                    }

                    $inlineProfilePath = Join-Path $projectProfilesDirectory ($inlineNameText + '.psd1')
                    if ([System.IO.File]::Exists($inlineProfilePath)) {
                        $skippedExistingProfileCount++
                    }
                    else {
                        $content = ConvertTo-MigrationPsd1Text -Value ([ordered]@{ Settings = $inlineConverted })
                        Write-MigrationFileContent -Path $inlineProfilePath -Content $content
                        $project.ExistingProfiles[$inlineNameText] = $inlineProfilePath
                        $writtenProfileCount++
                    }
                    $project.FinalProfileNames[$inlineNameText] = $inlineNameText
                    $convertedAnyInlineProfile = $true
                }
                if ($convertedAnyInlineProfile) {
                    $projectSettings.Remove($inlineProjectProfilesKey)
                    try {
                        Write-MigrationFileContent -Path $projectSettingsPath -Content (ConvertTo-MigrationPsd1Text -Value $projectSettings)
                    }
                    catch {
                        Write-Warning "Existing project deployment settings '$projectSettingsPath' could not be rewritten after inline profile migration: $($_.Exception.Message)"
                    }
                }
            }
        }
    }

    foreach ($folderName in @('profiles', 'drafts')) {
        $folder = Join-Path $project.PrivateRoot $folderName
        if (-not [System.IO.Directory]::Exists($folder)) { continue }
        foreach ($projectFile in ([System.IO.Directory]::GetFiles($folder, '*.psd1') | Sort-Object)) {
            $profileName = [System.IO.Path]::GetFileNameWithoutExtension($projectFile)
            if (-not (Test-ProjectProfileName $profileName)) { continue }
            try {
                $projectData = Import-PowerShellDataFile -LiteralPath $projectFile -ErrorAction Stop
            }
            catch {
                Write-Warning "Ignoring invalid project deployment $folderName file '$projectFile': $($_.Exception.Message)"
                continue
            }
            if ($projectData -isnot [System.Collections.IDictionary]) {
                Write-Warning "Ignoring invalid project deployment $folderName file '$projectFile'."
                continue
            }

            $isDraft = $folderName -eq 'drafts'
            if (Test-MigrationSettingsProfile $projectData) {
                $settingsKey = Find-DictionaryKey $projectData 'Settings'
                $projectSettingsData = $projectData[$settingsKey]
                $changed = $false
                if ($project.Name -eq 'repeaters') {
                    if ($null -eq (Find-DictionaryKey $projectSettingsData 'MapProvider')) {
                        $projectSettingsData['MapProvider'] = 'OpenFreeMap'
                        $changed = $true
                    }
                    $legacyKey = Get-LegacyPlaintextMapsKey -OldProfile $projectData -ProfileName $profileName
                    if ($null -ne $legacyKey) {
                        $destination = Get-ProjectSecretPath -Project $project -ProfileName $profileName -Key 'MapsApiKey'
                        if (Write-MigrationProtectedSecretIfMissing -DestinationPath $destination -Plaintext $legacyKey) {
                            $writtenSecretCount++
                        }
                        if (Remove-MigrationMapsKeyFields -Container $projectSettingsData) { $changed = $true }
                        if (Remove-MigrationMapsKeyFields -Container $projectData) { $changed = $true }
                    }
                }
                if ($changed) {
                    try {
                        Write-MigrationFileContent -Path $projectFile -Content (ConvertTo-MigrationPsd1Text -Value $projectData)
                        if ($isDraft) { $writtenDraftCount++ } else { $writtenProfileCount++ }
                    }
                    catch {
                        Write-Warning "Project deployment $folderName file '$projectFile' could not be rewritten: $($_.Exception.Message)"
                    }
                }
                continue
            }

            try {
                if ($project.Name -eq 'repeaters') {
                    $converted = Convert-RepeatersProfileSettings -OldProfile $projectData -RepeaterKeyMap $repeaterKeyMap
                    $legacyKey = Get-LegacyPlaintextMapsKey -OldProfile $projectData -ProfileName $profileName
                    if ($null -ne $legacyKey) {
                        $destination = Get-ProjectSecretPath -Project $project -ProfileName $profileName -Key 'MapsApiKey'
                        if (Write-MigrationProtectedSecretIfMissing -DestinationPath $destination -Plaintext $legacyKey) {
                            $writtenSecretCount++
                        }
                    }
                }
                else {
                    $converted = Convert-AprsProfileSettings -OldProfile $projectData
                }
            }
            catch {
                Write-Warning "Project deployment $folderName file '$projectFile' could not be converted: $($_.Exception.Message)"
                continue
            }

            try {
                $content = ConvertTo-MigrationPsd1Text -Value ([ordered]@{ Settings = $converted })
                Write-MigrationFileContent -Path $projectFile -Content $content
                if ($isDraft) { $writtenDraftCount++ } else { $writtenProfileCount++ }
            }
            catch {
                Write-Warning "Project deployment $folderName file '$projectFile' could not be rewritten: $($_.Exception.Message)"
            }
        }
    }

    $projectSecretsDirectory = Join-Path $project.PrivateRoot 'secrets'
    if ([System.IO.Directory]::Exists($projectSecretsDirectory)) {
        foreach ($projectSecretFile in ([System.IO.Directory]::GetFiles($projectSecretsDirectory, '*.dpapi') | Sort-Object)) {
            $secretName = [System.IO.Path]::GetFileNameWithoutExtension($projectSecretFile)
            $targetProfile = $null
            $targetKey = $null
            foreach ($profileName in @($project.ExistingProfiles.Keys)) {
                if ($project.Name -eq 'repeaters') {
                    if ($secretName -ieq (Get-LegacyMapsSecretName -ProfileName $profileName)) {
                        $targetProfile = $profileName
                        $targetKey = 'MapsApiKey'
                        break
                    }
                    if ($secretName -ieq (Get-LegacyDefaultSecretName -ProfileName $profileName -Prefix 'repeaters-')) {
                        $targetProfile = $profileName
                        $targetKey = 'Password'
                        break
                    }
                }
                elseif ($project.Name -eq 'apiproxyserver') {
                    if ($secretName -ieq (Get-LegacyDefaultSecretName -ProfileName $profileName -Prefix 'aprs-')) {
                        $targetProfile = $profileName
                        $targetKey = 'Password'
                        break
                    }
                }
            }
            if ($null -eq $targetProfile -or $null -eq $targetKey) { continue }
            $destination = Get-ProjectSecretPath -Project $project -ProfileName $targetProfile -Key $targetKey
            if ([string]::Equals([System.IO.Path]::GetFullPath($destination), [System.IO.Path]::GetFullPath($projectSecretFile), [System.StringComparison]::OrdinalIgnoreCase)) {
                continue
            }
            if (Copy-MigrationSecretFileIfMissing -SourcePath $projectSecretFile -DestinationPath $destination) {
                $writtenSecretCount++
            }
            if ([System.IO.File]::Exists($destination)) {
                try {
                    [System.IO.File]::Delete($projectSecretFile)
                }
                catch {
                    Write-Warning "Legacy project secret '$projectSecretFile' was migrated but could not be removed: $($_.Exception.Message)"
                }
            }
        }
    }
}

foreach ($profile in @($profileMap.Values | Sort-Object Name)) {
    $profileName = $profile.Name
    if (-not (Test-ProjectProfileName $profileName)) {
        Write-Warning "Legacy deployment profile '$profileName' cannot be represented as a project-local profile name; leaving it unmigrated."
        $hasUnmigratedLegacyData = $true
        continue
    }

    try {
        $repeatersSettings = Convert-RepeatersProfileSettings -OldProfile $profile.Data -RepeaterKeyMap $repeaterKeyMap
        $aprsSettings = Convert-AprsProfileSettings -OldProfile $profile.Data
    }
    catch {
        Write-Warning "Legacy deployment profile '$profileName' could not be converted: $($_.Exception.Message)"
        $hasUnmigratedLegacyData = $true
        continue
    }

    $convertedByProject = @{
        repeaters  = $repeatersSettings
        apiproxyserver = $aprsSettings
    }

    foreach ($project in $projects) {
        $converted = $convertedByProject[$project.Name]
        if ($project.ExistingProfiles.ContainsKey($profileName)) {
            $skippedExistingProfileCount++
        }
        else {
            $profilePath = Join-Path (Join-Path $project.PrivateRoot 'profiles') ($profileName + '.psd1')
            $content = ConvertTo-MigrationPsd1Text -Value ([ordered]@{ Settings = $converted })
            if (Write-MigrationFileIfMissing -Path $profilePath -Content $content) {
                $writtenProfileCount++
            }
        }
        $project.FinalProfileNames[$profileName] = $profileName
    }

    $repeatersMapsSecretName = Get-LegacyMapsSecretName -ProfileName $profileName
    if ($secretFiles.ContainsKey($repeatersMapsSecretName)) {
        [void]$handledSecretNames.Add($repeatersMapsSecretName)
        $destination = Get-ProjectSecretPath -Project ($projects[0]) -ProfileName $profileName -Key 'MapsApiKey'
        if (Copy-MigrationSecretFileIfMissing -SourcePath $secretFiles[$repeatersMapsSecretName] -DestinationPath $destination) {
            $writtenSecretCount++
        }
    }

    $plaintextMapsKey = Get-LegacyPlaintextMapsKey -OldProfile $profile.Data -ProfileName $profileName
    if ($null -ne $plaintextMapsKey) {
        $destination = Get-ProjectSecretPath -Project ($projects[0]) -ProfileName $profileName -Key 'MapsApiKey'
        if (Write-MigrationProtectedSecretIfMissing -DestinationPath $destination -Plaintext $plaintextMapsKey) {
            $writtenSecretCount++
        }
    }

    $repeatersPasswordSecret = Get-LegacyPasswordSecretName -OldProfile $profile.Data -SectionName 'Repeaters' -ProfileName $profileName
    if ($null -ne $repeatersPasswordSecret) {
        if ($secretFiles.ContainsKey($repeatersPasswordSecret)) {
            [void]$handledSecretNames.Add($repeatersPasswordSecret)
            $destination = Get-ProjectSecretPath -Project ($projects[0]) -ProfileName $profileName -Key 'Password'
            if (Copy-MigrationSecretFileIfMissing -SourcePath $secretFiles[$repeatersPasswordSecret] -DestinationPath $destination) {
                $writtenSecretCount++
            }
        }
        else {
            Write-Warning "Legacy profile '$profileName' references missing OpenSSH password secret '$repeatersPasswordSecret' for repeaters; no password secret was migrated."
        }
    }

    $aprsPasswordSecret = Get-LegacyPasswordSecretName -OldProfile $profile.Data -SectionName 'AprsServer' -ProfileName $profileName
    if ($null -ne $aprsPasswordSecret) {
        if ($secretFiles.ContainsKey($aprsPasswordSecret)) {
            [void]$handledSecretNames.Add($aprsPasswordSecret)
            $destination = Get-ProjectSecretPath -Project ($projects[1]) -ProfileName $profileName -Key 'Password'
            if (Copy-MigrationSecretFileIfMissing -SourcePath $secretFiles[$aprsPasswordSecret] -DestinationPath $destination) {
                $writtenSecretCount++
            }
        }
        else {
            Write-Warning "Legacy profile '$profileName' references missing OpenSSH password secret '$aprsPasswordSecret' for apiproxyserver; no password secret was migrated."
        }
    }
}

foreach ($draft in @($legacyDrafts | Sort-Object Name)) {
    $draftName = $draft.Name
    if (-not (Test-ProjectProfileName $draftName)) {
        Write-Warning "Legacy deployment draft '$draftName' cannot be represented as a project-local profile name; leaving it unmigrated."
        $hasUnmigratedLegacyData = $true
        continue
    }

    try {
        $repeatersDraft = Convert-RepeatersProfileSettings -OldProfile $draft.Data -RepeaterKeyMap $repeaterKeyMap
        $aprsDraft = Convert-AprsProfileSettings -OldProfile $draft.Data
    }
    catch {
        Write-Warning "Legacy deployment draft '$draftName' could not be converted: $($_.Exception.Message)"
        $hasUnmigratedLegacyData = $true
        continue
    }

    $draftsByProject = @{
        repeaters  = $repeatersDraft
        apiproxyserver = $aprsDraft
    }
    foreach ($project in $projects) {
        if ($project.ExistingDrafts.ContainsKey($draftName)) { continue }
        $draftPath = Join-Path (Join-Path $project.PrivateRoot 'drafts') ($draftName + '.psd1')
        $content = ConvertTo-MigrationPsd1Text -Value ([ordered]@{ Settings = $draftsByProject[$project.Name] })
        if (Write-MigrationFileIfMissing -Path $draftPath -Content $content) {
            $writtenDraftCount++
        }
    }
}

if (-not [string]::IsNullOrWhiteSpace($legacyDefaultProfile)) {
    foreach ($project in $projects) {
        $canonicalDefault = $null
        if ($project.FinalProfileNames.TryGetValue($legacyDefaultProfile, [ref]$canonicalDefault)) {
            $settingsPath = Join-Path $project.PrivateRoot 'deploy.settings.psd1'
            $existingDefault = $null
            $canReadExistingSettings = $true
            if ([System.IO.File]::Exists($settingsPath)) {
                try {
                    $existingSettings = Import-PowerShellDataFile -LiteralPath $settingsPath -ErrorAction Stop
                    if ($existingSettings -is [System.Collections.IDictionary]) {
                        $existingDefaultKey = Find-DictionaryKey $existingSettings 'DefaultProfile'
                        if ($null -ne $existingDefaultKey -and $null -ne $existingSettings[$existingDefaultKey]) {
                            $existingDefault = [string]$existingSettings[$existingDefaultKey]
                        }
                    }
                }
                catch {
                    Write-Warning "Existing project deployment settings '$settingsPath' could not be read: $($_.Exception.Message)"
                    $canReadExistingSettings = $false
                    $hasUnmigratedLegacyData = $true
                }
            }
            if ($canReadExistingSettings -and [string]::IsNullOrWhiteSpace($existingDefault)) {
                $content = ConvertTo-MigrationPsd1Text -Value ([ordered]@{ DefaultProfile = $canonicalDefault })
                [void](Write-MigrationFileIfMissing -Path $settingsPath -Content $content)
            }
        }
        else {
            Write-Warning "Legacy default deployment profile '$legacyDefaultProfile' has no matching project profile in $($project.Name)."
        }
    }
}

foreach ($secretName in @($secretFiles.Keys | Sort-Object)) {
    if (-not $handledSecretNames.Contains($secretName)) {
        Write-Warning "Legacy deployment secret '$secretName' is not referenced by any migrated profile; preserving it in the archived legacy folder."
        $hasUnmigratedLegacyData = $true
    }
}

if ($hasLegacyRoot) {
    foreach ($file in [System.IO.Directory]::EnumerateFiles($legacyRoot, '*', [System.IO.SearchOption]::AllDirectories)) {
        $relativePath = [System.IO.Path]::GetRelativePath($legacyRoot, $file).Replace('\', '/')
        if ($relativePath -ieq 'deploy.settings.psd1' -or
            $relativePath -match '^profiles/[^/]+\.psd1$' -or
            $relativePath -match '^secrets/[^/]+\.dpapi$' -or
            $relativePath -match '^drafts/[^/]+\.psd1$') {
            continue
        }
        Write-Warning "Legacy deployment state file '$relativePath' is not recognized; preserving it in the archived legacy folder."
        $hasUnmigratedLegacyData = $true
    }

    if ($hasUnmigratedLegacyData) {
        $privateRoot = Split-Path -Parent $legacyRoot
        $archivePath = Join-Path $privateRoot 'deployment.migrated'
        if ([System.IO.Directory]::Exists($archivePath) -or [System.IO.File]::Exists($archivePath)) {
            $suffix = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')
            $archivePath = Join-Path $privateRoot ("deployment.migrated-$suffix")
            $counter = 1
            while ([System.IO.Directory]::Exists($archivePath) -or [System.IO.File]::Exists($archivePath)) {
                $counter++
                $archivePath = Join-Path $privateRoot ("deployment.migrated-$suffix-$counter")
            }
        }
        [System.IO.Directory]::Move($legacyRoot, $archivePath)
        Write-Warning "Legacy deployment state contained unmigrated items and was archived to '$archivePath'."
    }
    else {
        [System.IO.Directory]::Delete($legacyRoot, $true)
    }
}

Write-Host ("[build.ps1] Migrated legacy deployment state to project-local stores: {0} profile file(s), {1} draft file(s), {2} secret file(s)." -f $writtenProfileCount, $writtenDraftCount, $writtenSecretCount)
if ($skippedExistingProfileCount -gt 0) {
    Write-Host ("[build.ps1] Kept {0} existing project-local deployment profile file(s)." -f $skippedExistingProfileCount)
}
