param($State, $PluginConfiguration, $Deployment)

$ErrorActionPreference = 'Stop'

if ($null -eq $Deployment -or -not ($Deployment -is [System.Collections.IDictionary])) {
    return
}

$settings = $Deployment['Settings']
if ($null -eq $settings -or -not ($settings -is [System.Collections.IDictionary])) {
    return
}

function Get-SettingEntry {
    param($Table, [string]$Key)

    if ($null -eq $Table -or -not ($Table -is [System.Collections.IDictionary])) {
        return [PSCustomObject]@{ Present = $false; Value = $null }
    }
    if ($Table.Contains($Key)) {
        return [PSCustomObject]@{ Present = $true; Value = $Table[$Key] }
    }
    foreach ($existingKey in @($Table.Keys)) {
        if ([string]$existingKey -ieq $Key) {
            return [PSCustomObject]@{ Present = $true; Value = $Table[$existingKey] }
        }
    }
    return [PSCustomObject]@{ Present = $false; Value = $null }
}

function Get-StringSetting {
    param($Table, [string]$Key, [string]$Default = '')

    $entry = Get-SettingEntry -Table $Table -Key $Key
    if (-not $entry.Present -or $null -eq $entry.Value) { return $Default }
    return [string]$entry.Value
}

function Convert-AllowedList {
    param([AllowNull()][string]$Value, [string[]]$Defaults)

    $text = ([string]$Value).Trim()
    if ($text -eq '') { return @($Defaults) }
    if ($text -eq '*') { return @('*') }
    $items = @($text -split '[;,]' |
        ForEach-Object { $_.Trim() } |
        Where-Object { $_ -ne '' })
    if ($items.Count -eq 0) { return @($Defaults) }
    if ($items -contains '*') { return @('*') }
    return @($items)
}

function Convert-ProxyPrefix {
    param([AllowNull()][string]$Value, [string]$RepeaterId, [string]$DefaultPrefix)

    if ($null -eq $Value) { $Value = $DefaultPrefix }
    $prefix = $Value.Trim().Replace('\', '/')
    if ($prefix -eq '' -or $prefix -eq '/') { return '/' }
    if ($prefix -match '^[a-zA-Z][a-zA-Z0-9+.-]*://') {
        throw ("API proxy server: repeater '{0}' LocalApiProxyPrefix must be a relative path." -f $RepeaterId)
    }
    if ($prefix -match '[\s?#]') {
        throw ("API proxy server: repeater '{0}' LocalApiProxyPrefix contains invalid characters." -f $RepeaterId)
    }
    if (-not $prefix.StartsWith('/')) { $prefix = '/' + $prefix }
    if (-not $prefix.EndsWith('/')) { $prefix += '/' }
    return $prefix
}

function Convert-ProxyUpstream {
    param([AllowNull()][string]$Value, [string]$RepeaterId)

    $upstream = ([string]$Value).Trim()
    $uri = $null
    if ([string]::IsNullOrWhiteSpace($upstream) -or
        -not [Uri]::TryCreate($upstream, [UriKind]::Absolute, [ref]$uri) -or
        $uri.Scheme -notin @('http', 'https') -or
        -not [string]::IsNullOrWhiteSpace($uri.Query) -or
        -not [string]::IsNullOrWhiteSpace($uri.Fragment)) {
        throw ("API proxy server: repeater '{0}' UpstreamOrigin must be an absolute http(s) base URL." -f $RepeaterId)
    }
    if (-not $upstream.EndsWith('/')) { $upstream += '/' }
    return $upstream
}

$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$defaultsPath = Join-Path $projectRoot 'config/deployment.defaults.json'
if (-not [IO.File]::Exists($defaultsPath)) {
    throw "API proxy server: deployment defaults file not found at '$defaultsPath'."
}
$defaults = [IO.File]::ReadAllText($defaultsPath) | ConvertFrom-Json -AsHashtable -Depth 100

$allowedOrigins = Convert-AllowedList `
    -Value (Get-StringSetting -Table $settings -Key 'AllowedOrigins' '') `
    -Defaults @($defaults['allowedOrigins'])
$allowedReferers = Convert-AllowedList `
    -Value (Get-StringSetting -Table $settings -Key 'AllowedReferers' '') `
    -Defaults @($defaults['allowedReferers'])

$audioWindowSeconds = [int]$defaults['cache']['audioWindowSeconds']
$audioWindowEntry = Get-SettingEntry -Table $settings -Key 'AudioCacheWindowHours'
if ($audioWindowEntry.Present -and $null -ne $audioWindowEntry.Value -and
    -not [string]::IsNullOrWhiteSpace([string]$audioWindowEntry.Value)) {
    $hours = 0.0
    if (-not [double]::TryParse([string]$audioWindowEntry.Value,
            [System.Globalization.NumberStyles]::Float,
            [System.Globalization.CultureInfo]::InvariantCulture,
            [ref]$hours) -or $hours -lt 0) {
        throw 'API proxy server: AudioCacheWindowHours must be a non-negative number.'
    }
    $audioWindowSeconds = [int][Math]::Round($hours * 3600.0)
}

$repeaterSettings = (Get-SettingEntry -Table $settings -Key 'Repeaters').Value
$defaultRepeaters = $defaults['repeaters']
$apiRepeaters = [ordered]@{}
foreach ($definition in @(
        @{ Id = 'pi2nos'; ProfileKey = 'PI2NOS' },
        @{ Id = 'pi3utr'; ProfileKey = 'PI3UTR' }
    )) {
    $id = $definition.Id
    $defaultEntry = $defaultRepeaters[$id]
    $enabled = $true
    $prefixText = [string]$defaultEntry['prefix']
    $upstreamText = [string]$defaultEntry['upstream']

    if ($repeaterSettings -is [System.Collections.IDictionary]) {
        $entry = Get-SettingEntry -Table $repeaterSettings -Key $definition.ProfileKey
        if ($entry.Present) {
            if ($null -eq $entry.Value) {
                $enabled = $false
            }
            elseif ($entry.Value -is [bool]) {
                $enabled = [bool]$entry.Value
            }
            elseif ($entry.Value -is [System.Collections.IDictionary]) {
                $prefixEntry = Get-SettingEntry -Table $entry.Value -Key 'LocalApiProxyPrefix'
                if ($prefixEntry.Present) {
                    $prefixText = if ($null -eq $prefixEntry.Value) { $null } else { [string]$prefixEntry.Value }
                }
                $upstreamEntry = Get-SettingEntry -Table $entry.Value -Key 'UpstreamOrigin'
                if ($upstreamEntry.Present) {
                    $upstreamText = [string]$upstreamEntry.Value
                }
            }
            else {
                $enabled = $false
            }
        }
    }

    if (-not $enabled) { continue }
    $prefix = Convert-ProxyPrefix -Value $prefixText -RepeaterId $id -DefaultPrefix ([string]$defaultEntry['prefix'])
    $upstream = Convert-ProxyUpstream -Value $upstreamText -RepeaterId $id
    $apiRepeaters[$id] = [ordered]@{
        prefix   = $prefix
        upstream = $upstream
    }
}
if ($apiRepeaters.Count -eq 0) {
    throw 'API proxy server: at least one repeater must be enabled.'
}

$aprsSettings = (Get-SettingEntry -Table $settings -Key 'Aprs').Value
$defaultAprs = $defaults['aprs']
$defaultSources = @($defaultAprs['sources'])
$hostName = [string]($defaultAprs['host'] ?? 'rotate.aprs2.net')
$port = [int]($defaultAprs['port'] ?? 14580)
$callsign = [string]$defaultAprs['callsign']
$netherlandsFilter = if ($defaultSources.Count -gt 0) { [string]$defaultSources[0]['filter'] } else { '' }
$caribbeanFilter = if ($defaultSources.Count -gt 1) { [string]$defaultSources[1]['filter'] } else { '' }
if ($aprsSettings -is [System.Collections.IDictionary]) {
    $hostName = (Get-StringSetting -Table $aprsSettings -Key 'Host' $hostName).Trim()
    if ([string]::IsNullOrWhiteSpace($hostName)) {
        throw 'API proxy server: APRS-IS server host is required.'
    }
    $portEntry = Get-SettingEntry -Table $aprsSettings -Key 'Port'
    if ($portEntry.Present -and $null -ne $portEntry.Value -and
        -not [string]::IsNullOrWhiteSpace([string]$portEntry.Value)) {
        $parsedPort = 0
        if (-not [int]::TryParse([string]$portEntry.Value, [ref]$parsedPort) -or
            $parsedPort -le 0 -or $parsedPort -gt 65535) {
            throw 'API proxy server: APRS-IS server port must be between 1 and 65535.'
        }
        $port = $parsedPort
    }
    $callsign = (Get-StringSetting -Table $aprsSettings -Key 'Callsign' $callsign).Trim()
    if ([string]::IsNullOrWhiteSpace($callsign)) {
        throw 'API proxy server: APRS login callsign is required.'
    }
    $netherlandsEntry = Get-SettingEntry -Table $aprsSettings -Key 'NetherlandsFilter'
    if ($netherlandsEntry.Present) {
        $netherlandsFilter = if ($null -eq $netherlandsEntry.Value) { '' } else { ([string]$netherlandsEntry.Value).Trim() }
    }
    $caribbeanEntry = Get-SettingEntry -Table $aprsSettings -Key 'CaribbeanFilter'
    if ($caribbeanEntry.Present) {
        $caribbeanFilter = if ($null -eq $caribbeanEntry.Value) { '' } else { ([string]$caribbeanEntry.Value).Trim() }
    }
}

$sources = [System.Collections.Generic.List[object]]::new()
$filters = @($netherlandsFilter, $caribbeanFilter)
for ($sourceIndex = 0; $sourceIndex -lt $filters.Count; $sourceIndex++) {
    $filter = [string]$filters[$sourceIndex]
    if ([string]::IsNullOrWhiteSpace($filter)) { continue }

    $sources.Add([ordered]@{
            host     = $hostName
            port     = $port
            filter   = $filter
            callsign = $callsign
        })
}
if ($sources.Count -eq 0) {
    throw 'API proxy server: at least one APRS-IS filter (Netherlands or Caribbean) must not be empty.'
}

$override = [ordered]@{
    allowedOrigins  = @($allowedOrigins)
    allowedReferers = @($allowedReferers)
    cache           = [ordered]@{ audioWindowSeconds = $audioWindowSeconds }
    apiRepeaters    = $apiRepeaters
    sources         = @($sources.ToArray())
}
$json = $override | ConvertTo-Json -Depth 20
$outputPath = Join-Path $projectRoot 'config/deployment.json'
$temporaryPath = $outputPath + '.tmp-' + [guid]::NewGuid().ToString('N')
[IO.File]::WriteAllText($temporaryPath, $json + "`n", [Text.UTF8Encoding]::new($false))
[IO.File]::Move($temporaryPath, $outputPath, $true)
