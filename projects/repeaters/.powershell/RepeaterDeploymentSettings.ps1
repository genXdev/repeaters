# Project-specific deployment settings processing for the repeaters project.
# Runs in-process from 0.5_Process_DeploymentSettings.ps1 during -Deploy.

$script:RepeatersGoogleMapsApiKeyPlaceholder = 'Enter-Your-GoogleMaps-API-Key-Here'

function Test-SettingHasKey {
    param($Table, [string]$Key)

    if ($null -eq $Table -or -not ($Table -is [System.Collections.IDictionary])) { return $false }
    return $Table.Contains($Key)
}

function Get-SettingValue {
    param($Table, [string]$Key, $Default = $null)

    if (Test-SettingHasKey $Table $Key) {
        $value = $Table[$Key]
        if ($null -ne $value) { return $value }
    }
    return $Default
}

function Copy-SettingValue {
    param($Value)

    if ($null -eq $Value) { return $null }

    if ($Value -is [System.Collections.IDictionary]) {
        $copy = [ordered]@{}
        foreach ($key in $Value.Keys) {
            $copy[[string]$key] = Copy-SettingValue -Value $Value[$key]
        }
        return $copy
    }

    if ($Value -is [string] -or $Value -is [System.ValueType]) { return $Value }

    if ($Value -is [System.Collections.IEnumerable]) {
        $items = [System.Collections.Generic.List[object]]::new()
        foreach ($item in $Value) { $items.Add((Copy-SettingValue -Value $item)) }
        return ,$items.ToArray()
    }

    return $Value
}

function Test-AbsoluteHttpUrl {
    param([string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) { return $false }
    $uri = $null
    if (-not [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref]$uri)) { return $false }
    return $uri.Scheme -in @('http', 'https')
}

function Test-RepeaterChoiceYes {
    param($Value)

    if ($Value -is [bool]) { return [bool]$Value }
    $text = ([string]$Value).Trim()
    return ($text -ieq 'Yes' -or $text -ieq 'True')
}

function Join-RepeaterBaseUrl {
    param([string]$BaseUrl, [string]$RelativePath)

    $base = ConvertTo-UrlTrailingSlash $BaseUrl
    if ([string]::IsNullOrWhiteSpace($RelativePath)) { return $base }
    return $base + $RelativePath.TrimStart('/')
}

function ConvertTo-UrlTrailingSlash {
    param([string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) { return '' }
    $trimmed = $Value.Trim()
    if ($trimmed.EndsWith('/')) { return $trimmed }
    return $trimmed + '/'
}

function Get-UrlOrigin {
    param([string]$Url)

    if (-not (Test-AbsoluteHttpUrl $Url)) { return $null }
    $uri = [Uri]::new($Url)
    return $uri.Scheme + '://' + $uri.Authority
}

function Read-RepeatersRegistryTemplate {
    param([Parameter(Mandatory)][string]$ProjectRoot)

    $path = Join-Path $ProjectRoot '.defaults-config/repeaters.json'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Repeater registry template not found: $path"
    }
    $registry = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json -AsHashtable -Depth 100
    if (-not ($registry -is [System.Collections.IDictionary])) {
        throw "Invalid repeater registry template: $path"
    }
    return $registry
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
        hamnet           = 'metadata/hamnet.json'
        aprsEvents       = 'api/aprs/events'
        aprsStations     = 'api/aprs/stations'
    }
}

function Get-RepeaterTopologyDefaults {
    param(
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$PwaConfigurationPath
    )

    $template = Read-RepeatersRegistryTemplate -ProjectRoot $ProjectRoot
    $reverseEndpoints = @()

    if (Test-Path -LiteralPath $PwaConfigurationPath -PathType Leaf) {
        $configuration = Get-Content -LiteralPath $PwaConfigurationPath -Raw |
            ConvertFrom-Json -AsHashtable -Depth 100
        foreach ($plugin in @(Get-SettingValue $configuration 'Plugins' @())) {
            if ([string](Get-SettingValue $plugin 'PluginName' '') -eq 'PWAMetaPlugin') {
                $pluginConfig = Get-SettingValue $plugin 'PluginConfiguration' $null
                $webServer = Get-SettingValue $pluginConfig 'WebServer' $null
                $reverseEndpoints = @(Get-SettingValue $webServer 'ReverseProxyEndpoints' @())
                break
            }
        }
    }

    $result = [ordered]@{}
    $sharedAprsBase = ''
    foreach ($entry in @(Get-SettingValue $template 'repeaters' @())) {
        $id = [string](Get-SettingValue $entry 'id' '')
        if ([string]::IsNullOrWhiteSpace($id)) { continue }
        $id = $id.ToLowerInvariant()
        $apiBase = [string](Get-SettingValue $entry 'apiBase' '')
        if ($apiBase.Length -gt 0 -and -not $apiBase.EndsWith('/')) { $apiBase += '/' }

        $upstream = ''
        $apiPath = $apiBase + 'api/'
        $aprsPath = $apiBase + 'api/aprs/'
        foreach ($endpoint in $reverseEndpoints) {
            $path = [string](Get-SettingValue $endpoint 'Path' '')
            $target = [string](Get-SettingValue $endpoint 'TargetUrl' '')
            if ($path -ieq $aprsPath) {
                $aprsBase = $target -replace '\{R:1\}$', ''
                if ([string]::IsNullOrWhiteSpace($sharedAprsBase) -and
                    -not [string]::IsNullOrWhiteSpace($aprsBase)) {
                    $sharedAprsBase = $aprsBase
                }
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
        }
    }
    return [PSCustomObject]@{
        Repeaters   = $result
        AprsBaseUrl = $sharedAprsBase
    }
}

function Find-RepeatersProfileKey {
    param($RepeatersSettings, [string]$Id, [string]$Callsign, [string]$Name)

    foreach ($key in @($RepeatersSettings.Keys)) {
        $keyText = [string]$key
        if ($keyText -in @(
                'ApiMode', 'DefaultRepeaterId', 'AprsBaseUrl', 'ExtraRepeaters',
                'UseCloudflareWorker', 'ConfigureApiProxyServerFallback',
                'ConfigureApiProxyServer', 'ApiProxyServerUrl', 'UseDirect')) { continue }
        if ($keyText -ieq $Id -or
            (-not [string]::IsNullOrWhiteSpace($Callsign) -and $keyText -ieq $Callsign) -or
            (-not [string]::IsNullOrWhiteSpace($Name) -and $keyText -ieq $Name)) {
            return $keyText
        }
    }
    return $null
}

function ConvertTo-RepeatersProfileEntry {
    param($Value)

    if ($Value -is [System.Collections.IDictionary]) {
        $entry = [ordered]@{ Enabled = $true }
        foreach ($field in @('LocalApiProxyPrefix', 'UpstreamOrigin', 'AprsBaseUrl')) {
            if (Test-SettingHasKey $Value $field) {
                $entry[$field] = if ($null -eq $Value[$field]) { '' } else { [string]$Value[$field] }
            }
        }
        if ((Test-SettingHasKey $Value 'Endpoints') -and $Value['Endpoints'] -is [System.Collections.IDictionary]) {
            $entry['Endpoints'] = Copy-SettingValue -Value $Value['Endpoints']
        }
        return ,$entry
    }
    if ($Value -is [bool]) {
        return ,([ordered]@{ Enabled = [bool]$Value })
    }
    return ,([ordered]@{ Enabled = $false })
}

function ConvertTo-RepeatersPlanProfileData {
    param(
        [Parameter(Mandatory)]$Settings,
        [Parameter(Mandatory)][string]$ProjectRoot,
        [Parameter(Mandatory)][string]$PwaConfigurationPath,
        [string]$ProfileName = ''
    )

    if (-not (Test-SettingHasKey $Settings 'Repeaters')) { return $null }
    $repeatersSettings = $Settings['Repeaters']
    if (-not ($repeatersSettings -is [System.Collections.IDictionary])) { return $null }

    $template = Read-RepeatersRegistryTemplate -ProjectRoot $ProjectRoot
    $topologyDefaults = Get-RepeaterTopologyDefaults -ProjectRoot $ProjectRoot `
        -PwaConfigurationPath $PwaConfigurationPath
    $entryDefaults = $topologyDefaults.Repeaters

    $extraRepeaters = @()
    if ((Test-SettingHasKey $repeatersSettings 'ExtraRepeaters') -and
        $repeatersSettings['ExtraRepeaters'] -is [System.Collections.IEnumerable] -and
        -not ($repeatersSettings['ExtraRepeaters'] -is [string])) {
        $extraRepeaters = @($repeatersSettings['ExtraRepeaters'])
    }

    $entries = [ordered]@{}
    foreach ($templateEntry in @(Get-SettingValue $template 'repeaters' @())) {
        $id = ([string](Get-SettingValue $templateEntry 'id' '')).ToLowerInvariant()
        if ([string]::IsNullOrWhiteSpace($id)) { continue }

        $matchedKey = Find-RepeatersProfileKey -RepeatersSettings $repeatersSettings -Id $id `
            -Callsign ([string](Get-SettingValue $templateEntry 'callsign' '')) `
            -Name ([string](Get-SettingValue $templateEntry 'name' ''))

        if ($null -ne $matchedKey) {
            $entries[$id] = ConvertTo-RepeatersProfileEntry -Value $repeatersSettings[$matchedKey]
        }
        else {
            $fallback = [ordered]@{ Enabled = $true }
            $defaults = if ($entryDefaults.Contains($id)) { $entryDefaults[$id] } else { $null }
            if ($defaults -is [System.Collections.IDictionary]) {
                foreach ($field in @('LocalApiProxyPrefix', 'UpstreamOrigin')) {
                    if (Test-SettingHasKey $defaults $field) { $fallback[$field] = $defaults[$field] }
                }
            }
            $entries[$id] = $fallback
        }
    }

    foreach ($extraEntry in $extraRepeaters) {
        if (-not ($extraEntry -is [System.Collections.IDictionary])) { continue }
        $id = ([string](Get-SettingValue $extraEntry 'id' '')).ToLowerInvariant()
        if ([string]::IsNullOrWhiteSpace($id) -or $entries.Contains($id)) { continue }
        $matchedKey = Find-RepeatersProfileKey -RepeatersSettings $repeatersSettings -Id $id `
            -Callsign ([string](Get-SettingValue $extraEntry 'callsign' '')) `
            -Name ([string](Get-SettingValue $extraEntry 'name' ''))
        if ($null -ne $matchedKey) {
            $entries[$id] = ConvertTo-RepeatersProfileEntry -Value $repeatersSettings[$matchedKey]
        }
    }

    $defaultRepeaterId = [string](Get-SettingValue $repeatersSettings 'DefaultRepeaterId' `
        (Get-SettingValue $template 'defaultRepeaterId' ''))

    if (-not (Test-SettingHasKey $repeatersSettings 'UseCloudflareWorker')) {
        $legacyApiMode = [string](Get-SettingValue $repeatersSettings 'ApiMode' 'Proxy')
        $legacyAprsBase = $topologyDefaults.AprsBaseUrl
        if (Test-SettingHasKey $repeatersSettings 'AprsBaseUrl') {
            $legacyAprsBase = if ($null -eq $repeatersSettings['AprsBaseUrl']) {
                ''
            }
            else {
                [string]$repeatersSettings['AprsBaseUrl']
            }
        }
        foreach ($id in @($entries.Keys)) {
            $topology = $entries[$id]
            if ($topology -isnot [System.Collections.IDictionary]) { continue }
            if (-not (Test-SettingHasKey $topology 'AprsBaseUrl')) {
                $topology['AprsBaseUrl'] = $legacyAprsBase
            }
        }
        return [ordered]@{
            Repeaters = [ordered]@{
                ApiMode           = $legacyApiMode
                DefaultRepeaterId = $defaultRepeaterId
                Entries           = $entries
                ExtraRepeaters    = $extraRepeaters
            }
        }
    }

    $useCloudflareWorker = Test-RepeaterChoiceYes `
        (Get-SettingValue $repeatersSettings 'UseCloudflareWorker' 'No')
    $apiServerRequested = $false
    $apiServerUrl = ''
    $useDirect = $false
    if ($useCloudflareWorker) {
        if (Test-RepeaterChoiceYes (Get-SettingValue $repeatersSettings `
                    'ConfigureApiProxyServerFallback' 'No')) {
            $apiServerRequested = $true
            $apiServerUrl = [string](Get-SettingValue $repeatersSettings 'ApiProxyServerUrl' '')
        }
    }
    elseif (Test-RepeaterChoiceYes (Get-SettingValue $repeatersSettings `
                'ConfigureApiProxyServer' 'No')) {
        $apiServerRequested = $true
        $apiServerUrl = [string](Get-SettingValue $repeatersSettings 'ApiProxyServerUrl' '')
    }
    else {
        $useDirect = [bool](Get-SettingValue $repeatersSettings 'UseDirect' $false)
    }

    $apiServerBase = ''
    if ($apiServerRequested) {
        $apiServerBase = ConvertTo-UrlTrailingSlash $apiServerUrl
        if (-not (Test-AbsoluteHttpUrl $apiServerBase)) {
            $prefix = if ([string]::IsNullOrWhiteSpace($ProfileName)) {
                ''
            }
            else {
                ("Deployment profile '{0}': " -f $ProfileName)
            }
            throw ($prefix + 'Repeaters.ApiProxyServerUrl must be an absolute URL.')
        }
    }

    foreach ($id in @($entries.Keys)) {
        $topology = $entries[$id]
        if ($topology -isnot [System.Collections.IDictionary]) { continue }
        $fallbackEntry = if ($entryDefaults.Contains($id)) { $entryDefaults[$id] } else { $null }
        $fallbackPrefix = if ($fallbackEntry -is [System.Collections.IDictionary]) {
            [string](Get-SettingValue $fallbackEntry 'LocalApiProxyPrefix' '')
        }
        else {
            ''
        }
        $localPrefix = [string](Get-SettingValue $topology 'LocalApiProxyPrefix' $fallbackPrefix)
        if (-not [string]::IsNullOrWhiteSpace($localPrefix)) {
            $localPrefix = $localPrefix.TrimStart('/')
            if (-not $localPrefix.EndsWith('/')) { $localPrefix += '/' }
        }
        $topology['LocalApiProxyPrefix'] = $localPrefix

        if ($apiServerRequested) {
            $prefixedBase = Join-RepeaterBaseUrl -BaseUrl $apiServerBase -RelativePath $localPrefix
            $topology['UpstreamOrigin'] = $prefixedBase
            $topology['AprsBaseUrl'] = $prefixedBase + 'api/aprs/'
        }
        else {
            $officialUpstream = if ($fallbackEntry -is [System.Collections.IDictionary]) {
                [string](Get-SettingValue $fallbackEntry 'UpstreamOrigin' '')
            }
            else {
                ''
            }
            $topology['UpstreamOrigin'] = $officialUpstream
            $topology['AprsBaseUrl'] = $topologyDefaults.AprsBaseUrl
        }
    }

    $apiMode = if ($useDirect) { 'Direct' } else { 'Proxy' }
    return [ordered]@{
        Repeaters = [ordered]@{
            ApiMode           = $apiMode
            DefaultRepeaterId = $defaultRepeaterId
            Entries           = $entries
            ExtraRepeaters    = $extraRepeaters
        }
    }
}

function Resolve-RepeatersPlan {
    param(
        [Parameter(Mandatory)]$RegistryTemplate,
        $ProfileData,
        [string]$ProfileName = '',
        [string]$MapProvider = 'openfreemap'
    )

    $repeatersSection = $null
    if ($null -ne $ProfileData) {
        $repeatersSection = Get-SettingValue $ProfileData 'Repeaters' $null
    }

    if ($null -eq $repeatersSection) {
        $registryCopy = Copy-SettingValue -Value $RegistryTemplate
        $registryCopy['mapProvider'] = $MapProvider
        return [PSCustomObject]@{
            HasProfileApi  = $false
            ApiMode        = 'Proxy'
            MapProvider    = $MapProvider
            Registry       = $registryCopy
            EnabledIds     = @()
            DirectOrigins  = @()
            ProxyEndpoints = $null
            Shortcuts      = $null
            EnabledEntries = @()
        }
    }

    $apiMode = [string](Get-SettingValue $repeatersSection 'ApiMode' 'Proxy')
    if ($apiMode -notin @('Proxy', 'Direct')) {
        throw ("Deployment profile '{0}': Repeaters.ApiMode must be 'Proxy' or 'Direct'." -f $ProfileName)
    }

    $entries = Get-SettingValue $repeatersSection 'Entries' ([ordered]@{})
    $extraRepeaters = @(Get-SettingValue $repeatersSection 'ExtraRepeaters' @())

    $candidates = [System.Collections.Generic.List[object]]::new()
    foreach ($entry in @(Get-SettingValue $RegistryTemplate 'repeaters' @())) {
        $candidates.Add([PSCustomObject]@{ Entry = $entry; IsExtra = $false })
    }
    foreach ($extra in $extraRepeaters) {
        $candidates.Add([PSCustomObject]@{ Entry = $extra; IsExtra = $true })
    }

    $enabledEntries = [System.Collections.Generic.List[object]]::new()
    $seenIds = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)

    foreach ($candidate in $candidates) {
        $templateEntry = $candidate.Entry
        $id = ([string](Get-SettingValue $templateEntry 'id' '')).ToLowerInvariant()
        if ([string]::IsNullOrWhiteSpace($id)) {
            throw ("Deployment profile '{0}': every repeater needs an id." -f $ProfileName)
        }
        if (-not $seenIds.Add($id)) {
            throw ("Deployment profile '{0}': duplicate repeater id '{1}'." -f $ProfileName, $id)
        }

        $topology = if (Test-SettingHasKey $entries $id) { $entries[$id] } else { [ordered]@{} }
        if ($null -eq $topology -or -not ($topology -is [System.Collections.IDictionary])) {
            $topology = [ordered]@{}
        }

        $enabled = [bool](Get-SettingValue $topology 'Enabled' $true)
        $entry = Copy-SettingValue -Value $templateEntry
        $entry['id'] = $id
        if (-not $entry.Contains('endpoints') -or $null -eq $entry['endpoints']) {
            $entry['endpoints'] = New-DefaultRepeaterEndpoints
        }
        else {
            $entry['endpoints'] = Copy-SettingValue -Value $entry['endpoints']
        }

        $upstream = [string](Get-SettingValue $topology 'UpstreamOrigin' (Get-SettingValue $entry 'UpstreamOrigin' ''))
        $upstream = ConvertTo-UrlTrailingSlash $upstream

        $localApiProxyPrefix = [string](Get-SettingValue $topology 'LocalApiProxyPrefix' (Get-SettingValue $templateEntry 'apiBase' ''))
        if ($localApiProxyPrefix.Length -gt 0 -and -not $localApiProxyPrefix.EndsWith('/')) {
            $localApiProxyPrefix += '/'
        }

        $hasAprsBaseSetting = Test-SettingHasKey $topology 'AprsBaseUrl'
        $aprsBase = [string](Get-SettingValue $topology 'AprsBaseUrl' '')
        $endpointOverrides = Get-SettingValue $topology 'Endpoints' $null
        if ($endpointOverrides -is [System.Collections.IDictionary]) {
            foreach ($key in $endpointOverrides.Keys) {
                $value = $endpointOverrides[$key]
                if ($null -eq $value -or [string]::IsNullOrWhiteSpace([string]$value)) {
                    if ($entry['endpoints'].Contains([string]$key)) {
                        $entry['endpoints'].Remove([string]$key)
                    }
                }
                else {
                    $entry['endpoints'][[string]$key] = [string]$value
                }
            }
        }

        if (-not $enabled) { continue }

        $hasAprs = $entry['endpoints'].Contains('aprsEvents') -and $entry['endpoints'].Contains('aprsStations')
        if ($apiMode -eq 'Proxy') {
            if ($localApiProxyPrefix -match '^[a-z][a-z0-9+.-]*://') {
                throw ("Deployment profile '{0}': repeater '{1}' LocalApiProxyPrefix must be relative in Proxy mode." -f $ProfileName, $id)
            }
            $entry['apiBase'] = $localApiProxyPrefix
            if ([string]::IsNullOrWhiteSpace($upstream) -or -not (Test-AbsoluteHttpUrl $upstream)) {
                throw ("Deployment profile '{0}': Repeaters.Entries.{1}.UpstreamOrigin must be an absolute URL in Proxy mode." -f $ProfileName, $id)
            }
        }
        else {
            if (-not (Test-AbsoluteHttpUrl $upstream)) {
                throw ("Deployment profile '{0}': Repeaters.Entries.{1}.UpstreamOrigin must be an absolute URL in Direct mode." -f $ProfileName, $id)
            }
            $entry['apiBase'] = $upstream
        }

        if ($hasAprs -and [string]::IsNullOrWhiteSpace($aprsBase) -and
            -not $hasAprsBaseSetting -and $apiMode -eq 'Proxy') {
            $aprsBase = ConvertTo-UrlTrailingSlash ($upstream + 'api/aprs/')
        }
        if ($hasAprs -and -not [string]::IsNullOrWhiteSpace($aprsBase)) {
            $aprsBase = ConvertTo-UrlTrailingSlash $aprsBase
            if (-not (Test-AbsoluteHttpUrl $aprsBase)) {
                throw ("Deployment profile '{0}': repeater '{1}' AprsBaseUrl must be an absolute URL." -f $ProfileName, $id)
            }
            if ($apiMode -eq 'Direct') {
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
    }

    if ($enabledEntries.Count -eq 0) {
        throw ("Deployment profile '{0}': at least one repeater must be enabled." -f $ProfileName)
    }

    $enabledIds = @($enabledEntries | ForEach-Object { $_.Id })
    $defaultId = ([string](Get-SettingValue $repeatersSection 'DefaultRepeaterId' `
            (Get-SettingValue $RegistryTemplate 'defaultRepeaterId' $enabledIds[0]))).ToLowerInvariant()
    if ($defaultId -notin $enabledIds) {
        throw ("Deployment profile '{0}': DefaultRepeaterId '{1}' is not enabled." -f $ProfileName, $defaultId)
    }

    $registry = [ordered]@{
        defaultRepeaterId = $defaultId
        mapProvider       = $MapProvider
        repeaters         = @($enabledEntries | ForEach-Object { $_.Entry })
    }

    $proxyEndpoints = @()
    $directOrigins = [System.Collections.Generic.List[string]]::new()

    if ($apiMode -eq 'Proxy') {
        $proxyList = [System.Collections.Generic.List[object]]::new()
        foreach ($item in $enabledEntries) {
            if (($item.Entry['endpoints'].Contains('aprsEvents')) -and
                -not [string]::IsNullOrWhiteSpace($item.AprsBase)) {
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
            $proxyList.Add([ordered]@{ Path = $apiBase + 'metadata/'; TargetUrl = $upstream + 'metadata/{R:1}' })
            $proxyList.Add([ordered]@{ Path = $apiBase + 'repeater-info.json'; TargetUrl = $upstream + 'repeater-info.json' })
        }
        $proxyEndpoints = @($proxyList.ToArray())
    }
    else {
        $originSet = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($item in $enabledEntries) {
            $origin = Get-UrlOrigin $item.Upstream
            if ($origin -and $originSet.Add($origin)) { $directOrigins.Add($origin) }
            if (-not [string]::IsNullOrWhiteSpace($item.AprsBase)) {
                $aprsOrigin = Get-UrlOrigin $item.AprsBase
                if ($aprsOrigin -and $originSet.Add($aprsOrigin)) { $directOrigins.Add($aprsOrigin) }
            }
        }
    }

    $shortcuts = @($enabledEntries | ForEach-Object {
            $name = [string](Get-SettingValue $_.Entry 'name' $_.Id)
            [ordered]@{
                Url         = '/#/map/' + $_.Id
                Name        = $name
                Description = 'Open ' + $name + ' statuspage'
            }
        })

    return [PSCustomObject]@{
        HasProfileApi  = $true
        ApiMode        = $apiMode
        MapProvider    = $MapProvider
        Registry       = $registry
        EnabledIds     = $enabledIds
        DirectOrigins  = @($directOrigins.ToArray())
        ProxyEndpoints = $proxyEndpoints
        Shortcuts      = $shortcuts
        EnabledEntries = @($enabledEntries.ToArray())
    }
}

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

function Set-StringListValues {
    param(
        [Parameter(Mandatory)]$List,
        [AllowNull()]$Values
    )

    $List.Clear()
    if ($null -eq $Values) { return }
    foreach ($value in @($Values)) {
        if ($null -ne $value) { [void]$List.Add([string]$value) }
    }
}

function Update-DeploymentMetaConfiguration {
    param(
        [Parameter(Mandatory)]$MetaConfiguration,
        [Parameter(Mandatory)]$Settings,
        [Parameter(Mandatory)][string]$ProfileName,
        [Parameter(Mandatory)]$Plan
    )

    $app = $MetaConfiguration.AppMetaData
    $webServer = $MetaConfiguration.WebServer

    $siteUrl = [string](Get-SettingValue $Settings 'SiteUrl' '')
    if (-not [string]::IsNullOrWhiteSpace($siteUrl)) {
        if (-not (Test-AbsoluteHttpUrl $siteUrl)) {
            throw ("Deployment profile '{0}': SiteUrl must be an absolute URL." -f $ProfileName)
        }
        $oldSiteUrls = @(
            [string]$app.SiteUrlOptimized,
            [string]$app.SiteUrlUnoptimized
        ) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
        $newSiteUrl = ConvertTo-UrlTrailingSlash $siteUrl
        $newTrimmed = $newSiteUrl.TrimEnd('/')

        $app.SiteUrlOptimized = $newSiteUrl
        $app.SiteUrlUnoptimized = $newSiteUrl

        if ($null -ne $MetaConfiguration.ManifestExtensions) {
            $MetaConfiguration.ManifestExtensions.IdOptimized = $newTrimmed
            $MetaConfiguration.ManifestExtensions.IdUnoptimized = $newTrimmed
        }

        if ($oldSiteUrls.Count -gt 0 -and $null -ne $MetaConfiguration.OEmbed) {
            foreach ($oembed in $MetaConfiguration.OEmbed) {
                foreach ($propertyName in @('Endpoint', 'EmbedUrl', 'AuthorUrl', 'ProviderUrl', 'ThumbnailUrl')) {
                    $value = [string]$oembed.$propertyName
                    if ([string]::IsNullOrWhiteSpace($value)) { continue }
                    foreach ($oldSiteUrl in $oldSiteUrls) {
                        $oldTrimmed = $oldSiteUrl.TrimEnd('/')
                        if ($value -ieq $oldTrimmed) {
                            $oembed.$propertyName = $newTrimmed
                            break
                        }
                        if ($value.StartsWith($oldTrimmed + '/', [System.StringComparison]::OrdinalIgnoreCase)) {
                            $oembed.$propertyName = $newTrimmed + $value.Substring($oldTrimmed.Length)
                            break
                        }
                    }
                }
            }
        }
    }

    $robots = Get-SettingValue $Settings 'Robots' $null
    if ($robots -is [System.Collections.IDictionary]) {
        if (Test-SettingHasKey $robots 'Index') { $app.Robots.Index = [bool]$robots['Index'] }
        if (Test-SettingHasKey $robots 'Follow') { $app.Robots.Follow = [bool]$robots['Follow'] }
    }

    if (Test-SettingHasKey $Settings 'VirtualDir') {
        $app.VirtualDir = [string]$Settings['VirtualDir']
    }
    if (Test-SettingHasKey $Settings 'ServiceWorkerScope') {
        $MetaConfiguration.ServiceWorker.Scope = [string]$Settings['ServiceWorkerScope']
    }
    if (Test-SettingHasKey $Settings 'EnableHttpsRedirect') {
        $webServer.EnableHttpsRedirect = [bool]$Settings['EnableHttpsRedirect']
    }
    if (Test-SettingHasKey $Settings 'WwwRedirect') {
        $webServer.WwwRedirect = [bool]$Settings['WwwRedirect']
    }

    if (Test-SettingHasKey $Settings 'AssociatedWebAppsOptimized') {
        Set-StringListValues -List $MetaConfiguration.AssociatedWebAppsOptimized `
            -Values $Settings['AssociatedWebAppsOptimized']
    }
    if (Test-SettingHasKey $Settings 'AssociatedWebAppsUnoptimized') {
        Set-StringListValues -List $MetaConfiguration.AssociatedWebAppsUnoptimized `
            -Values $Settings['AssociatedWebAppsUnoptimized']
    }

    if ($Plan.HasProfileApi) {
        $webServer.ReverseProxyEndpoints.Clear()
        foreach ($endpoint in @($Plan.ProxyEndpoints)) {
            $item = [GenXdev.PWA.Plugins.PWAMeta.Configuration.PwaReverseProxyEndpoint]::new()
            $item.Path = [string](Get-SettingValue $endpoint 'Path' '')
            $item.TargetUrl = [string](Get-SettingValue $endpoint 'TargetUrl' '')
            [void]$webServer.ReverseProxyEndpoints.Add($item)
        }

        $app.Shortcuts.Clear()
        foreach ($shortcut in @($Plan.Shortcuts)) {
            $item = [GenXdev.PWA.Plugins.PWAMeta.Configuration.PWAShortcut]::new()
            $item.Url = [string](Get-SettingValue $shortcut 'Url' '')
            $item.Name = [string](Get-SettingValue $shortcut 'Name' '')
            $item.Description = [string](Get-SettingValue $shortcut 'Description' '')
            [void]$app.Shortcuts.Add($item)
        }
    }

    if ((Test-SettingHasKey $Settings 'ReverseProxyEndpoints') -and
        $Settings['ReverseProxyEndpoints'] -is [System.Collections.IEnumerable] -and
        -not ($Settings['ReverseProxyEndpoints'] -is [string])) {
        $webServer.ReverseProxyEndpoints.Clear()
        foreach ($endpoint in @($Settings['ReverseProxyEndpoints'])) {
            $item = [GenXdev.PWA.Plugins.PWAMeta.Configuration.PwaReverseProxyEndpoint]::new()
            $item.Path = [string](Get-SettingValue $endpoint 'Path' '')
            $item.TargetUrl = [string](Get-SettingValue $endpoint 'TargetUrl' '')
            [void]$webServer.ReverseProxyEndpoints.Add($item)
        }
    }

    $origins = [System.Collections.Generic.List[string]]::new()
    if (Test-SettingHasKey $Settings 'CspOrigins') {
        foreach ($origin in @(Get-SettingValue $Settings 'CspOrigins' @())) {
            if (-not [string]::IsNullOrWhiteSpace([string]$origin) -and -not $origins.Contains([string]$origin)) {
                $origins.Add([string]$origin)
            }
        }
    }
    foreach ($origin in @($Plan.DirectOrigins)) {
        if (-not [string]::IsNullOrWhiteSpace([string]$origin) -and -not $origins.Contains([string]$origin)) {
            $origins.Add([string]$origin)
        }
    }
    if ([string]$Plan.MapProvider -eq 'openfreemap') {
        $openFreeMapOrigin = 'https://tiles.openfreemap.org'
        if (-not $origins.Contains($openFreeMapOrigin)) {
            $origins.Add($openFreeMapOrigin)
        }
    }

    if ((Test-SettingHasKey $Settings 'CspOptimized') -and
        -not [string]::IsNullOrWhiteSpace([string]$Settings['CspOptimized'])) {
        $app.ContentSecurityPolicyOptimized = [string]$Settings['CspOptimized']
    }
    elseif ($origins.Count -gt 0) {
        $app.ContentSecurityPolicyOptimized = Merge-CspOrigins `
            -Csp ([string]$app.ContentSecurityPolicyOptimized) -Origins @($origins.ToArray())
    }

    if ((Test-SettingHasKey $Settings 'CspUnoptimized') -and
        -not [string]::IsNullOrWhiteSpace([string]$Settings['CspUnoptimized'])) {
        $app.ContentSecurityPolicyUnoptimized = [string]$Settings['CspUnoptimized']
    }
    elseif ($origins.Count -gt 0) {
        $app.ContentSecurityPolicyUnoptimized = Merge-CspOrigins `
            -Csp ([string]$app.ContentSecurityPolicyUnoptimized) -Origins @($origins.ToArray())
    }
}

function Invoke-RepeatersDeploymentSettings {
    param(
        [Parameter(Mandatory)]$State,
        [Parameter(Mandatory)]$Deployment
    )

    $settings = $Deployment['Settings']
    if (-not ($settings -is [System.Collections.IDictionary])) {
        throw 'Repeaters deployment settings are missing.'
    }
    $profileName = [string]$Deployment['ProfileName']

    $projectRoot = [string]$State.ProjectConfiguration.ProjectRootFolder
    $pwaConfigurationPath = Join-Path $projectRoot '.PWA-configuration.json'
    $template = Read-RepeatersRegistryTemplate -ProjectRoot $projectRoot
    $mapProviderSetting = ([string](Get-SettingValue $settings 'MapProvider' 'OpenFreeMap')).Trim().ToLowerInvariant()
    if ($mapProviderSetting -eq 'google') {
        $runtimeMapProvider = 'google'
    }
    elseif ($mapProviderSetting -eq 'openfreemap') {
        $runtimeMapProvider = 'openfreemap'
    }
    else {
        throw ("Deployment profile '{0}': MapProvider must be 'Google' or 'OpenFreeMap'." -f $profileName)
    }
    $profileData = ConvertTo-RepeatersPlanProfileData -Settings $settings `
        -ProjectRoot $projectRoot -PwaConfigurationPath $pwaConfigurationPath `
        -ProfileName $profileName
    $plan = Resolve-RepeatersPlan -RegistryTemplate $template `
        -ProfileData $profileData -ProfileName $profileName -MapProvider $runtimeMapProvider

    if ($runtimeMapProvider -eq 'google') {
        $mapsApiKey = [string](Get-SettingValue $settings 'MapsApiKey' '')
        if ([string]::IsNullOrWhiteSpace($mapsApiKey) -or
            $mapsApiKey -eq $script:RepeatersGoogleMapsApiKeyPlaceholder) {
            throw ("Deployment profile '{0}': Google Maps API key is missing. Provide it through the profile editor so it is stored encrypted for this user/machine." -f $profileName)
        }
        foreach ($entry in @(Get-SettingValue $plan.Registry 'repeaters' @())) {
            $entry['googleMapsApiKey'] = $mapsApiKey
        }
    }
    else {
        foreach ($entry in @(Get-SettingValue $plan.Registry 'repeaters' @())) {
            if ($entry.Contains('googleMapsApiKey')) {
                $entry.Remove('googleMapsApiKey')
            }
        }
    }

    $runtimeRegistryPath = Join-Path $projectRoot 'repeaters.json'
    $json = $plan.Registry | ConvertTo-Json -Depth 100
    [System.IO.File]::WriteAllText($runtimeRegistryPath, $json + [Environment]::NewLine,
        [System.Text.UTF8Encoding]::new($false))

    $metaPlugin = @($State.Plugins |
        Where-Object { $_.Info.Attribute.Name -eq 'PWAMetaPlugin' } |
        Select-Object -First 1)
    if ($null -ne $metaPlugin) {
        Update-DeploymentMetaConfiguration `
            -MetaConfiguration $metaPlugin.Instance.PluginConfiguration `
            -Settings $settings -ProfileName $profileName -Plan $plan
    }
}
