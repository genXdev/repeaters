Set-StrictMode -Version Latest

$script:CloudflareApiBase = 'https://api.cloudflare.com/client/v4'
$script:CloudflareWorkerUserAgent = 'GenXDevRepeatersWorkerDeployer/1.0'
$script:CloudflareWorkerCompatibilityDate = '2026-12-01'
$script:CloudflareWorkerEntryModule = 'worker.js'
$script:CloudflareWorkerMigrationTag = 'v1'
$script:CloudflareWorkerDurableObjectClasses = @('LiveEventsDurableObject', 'AprsDurableObject', 'FlvRelayDurableObject')
$script:CloudflareWorkerUpdateMigrationTag = 'v2'
$script:CloudflareWorkerUpdateAddedClasses = @('FlvRelayDurableObject')
$script:CloudflareWorkerDefaultAllowedUrls = @(
    'https://pi2nos.hamnet.nl/',
    'https://pi3utr.hamnet.nl/',
    'https://source-repeaters.genxdev.net/',
    'https://repeaters.genxdev.net/'
)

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

function ConvertTo-WorkerPrefix {
    param([AllowNull()][string]$Value, [string]$RepeaterId, [string]$DefaultPrefix)

    if ($null -eq $Value) { $Value = $DefaultPrefix }
    $prefix = $Value.Trim().Replace('\', '/')
    if ($prefix -eq '' -or $prefix -eq '/') { return '/' }
    if ($prefix -match '^[a-zA-Z][a-zA-Z0-9+.-]*://') {
        throw ("Cloudflare Worker: repeater '{0}' LocalApiProxyPrefix must be a relative path." -f $RepeaterId)
    }
    if ($prefix -match '[\s?#]') {
        throw ("Cloudflare Worker: repeater '{0}' LocalApiProxyPrefix contains invalid characters." -f $RepeaterId)
    }
    if (-not $prefix.StartsWith('/')) { $prefix = '/' + $prefix }
    if (-not $prefix.EndsWith('/')) { $prefix += '/' }
    return $prefix
}

function ConvertTo-WorkerUpstream {
    param([AllowNull()][string]$Value, [string]$RepeaterId)

    $upstream = ([string]$Value).Trim()
    $uri = $null
    if ([string]::IsNullOrWhiteSpace($upstream) -or
        -not [Uri]::TryCreate($upstream, [UriKind]::Absolute, [ref]$uri) -or
        $uri.Scheme -notin @('http', 'https') -or
        -not [string]::IsNullOrWhiteSpace($uri.Query) -or
        -not [string]::IsNullOrWhiteSpace($uri.Fragment)) {
        throw ("Cloudflare Worker: repeater '{0}' UpstreamOrigin must be an absolute http(s) base URL." -f $RepeaterId)
    }
    if (-not $upstream.EndsWith('/')) { $upstream += '/' }
    return $upstream
}

function ConvertTo-AllowedOrigins {
    param(
        [AllowNull()][string]$Value,
        [string[]]$Defaults = @()
    )

    $text = ([string]$Value).Trim()
    if ($text -eq '*') { return @('*') }
    if ($text -eq '') {
        if ($Defaults.Count -gt 0) { return @($Defaults) }
        return @('*')
    }
    $items = @($text -split '[;,]' |
        ForEach-Object { $_.Trim() } |
        Where-Object { $_ -ne '' })
    if ($items.Count -eq 0) {
        if ($Defaults.Count -gt 0) { return @($Defaults) }
        return @('*')
    }
    if ($items -contains '*') { return @('*') }
    return @($items)
}

function Read-JsonStringArray {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return @() }
    $parsed = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
    if ($null -eq $parsed) { return @() }
    return @(@($parsed) | ForEach-Object { [string]$_ })
}

function ConvertTo-CloudflareWorkerDeploymentPlan {
    param(
        [Parameter(Mandatory)]$Settings,
        [Parameter(Mandatory)][string]$SourcePath,
        [string]$ProfileName = ''
    )

    if (-not ($Settings -is [System.Collections.IDictionary])) {
        throw 'Cloudflare Worker: deployment settings are missing.'
    }

    $workerSettings = (Get-SettingEntry -Table $Settings -Key 'Worker').Value
    if (-not ($workerSettings -is [System.Collections.IDictionary])) {
        throw "Cloudflare Worker: the deployment profile '$ProfileName' is missing the Worker section. Run 'build -Project cloudflareWorker -ChangeDeployProfile' to configure it."
    }

    $workerName = (Get-StringSetting -Table $workerSettings -Key 'WorkerName').Trim()
    if ($workerName -notmatch '^[a-z0-9][a-z0-9_-]{0,62}$') {
        throw "Cloudflare Worker: WorkerName must be 1-63 lowercase letters, digits, hyphens, or underscores."
    }

    $accountId = (Get-StringSetting -Table $workerSettings -Key 'AccountId').Trim()
    if ([string]::IsNullOrWhiteSpace($accountId)) {
        throw 'Cloudflare Worker: AccountId is required.'
    }

    $apiToken = (Get-StringSetting -Table $workerSettings -Key 'DeploymentApiToken').Trim()
    if ([string]::IsNullOrWhiteSpace($apiToken)) {
        throw 'Cloudflare Worker: the Cloudflare API token is missing. Set it through the deployment profile editor; it is stored DPAPI-encrypted.'
    }

    $defaultsPath = Join-Path (Join-Path $SourcePath 'config') 'worker.defaults.json'
    if (-not (Test-Path -LiteralPath $defaultsPath -PathType Leaf)) {
        throw "Cloudflare Worker: defaults file not found at '$defaultsPath'. Run the build before deployment."
    }
    $defaults = Get-Content -LiteralPath $defaultsPath -Raw | ConvertFrom-Json -AsHashtable -Depth 100

    $defaultAllowedOrigins = @((Get-SettingEntry -Table $defaults -Key 'allowedOrigins').Value |
        Where-Object { $null -ne $_ } | ForEach-Object { [string]$_ })
    if ($defaultAllowedOrigins.Count -eq 0) { $defaultAllowedOrigins = @($script:CloudflareWorkerDefaultAllowedUrls) }
    $defaultAllowedReferers = @((Get-SettingEntry -Table $defaults -Key 'allowedReferers').Value |
        Where-Object { $null -ne $_ } | ForEach-Object { [string]$_ })
    if ($defaultAllowedReferers.Count -eq 0) { $defaultAllowedReferers = @($script:CloudflareWorkerDefaultAllowedUrls) }

    $defaultCache = (Get-SettingEntry -Table $defaults -Key 'cache').Value
    $defaultAudioWindowSeconds = 28800
    if ($defaultCache -is [System.Collections.IDictionary]) {
        $defaultAudioWindowText = Get-StringSetting -Table $defaultCache -Key 'audioWindowSeconds' '28800'
        $parsedDefaultWindow = 0
        if ([int]::TryParse($defaultAudioWindowText, [ref]$parsedDefaultWindow) -and $parsedDefaultWindow -ge 0) {
            $defaultAudioWindowSeconds = $parsedDefaultWindow
        }
    }

    $allowedOrigins = ConvertTo-AllowedOrigins -Value (Get-StringSetting -Table $workerSettings -Key 'AllowedOrigins' '') -Defaults $defaultAllowedOrigins
    $allowedReferers = ConvertTo-AllowedOrigins -Value (Get-StringSetting -Table $workerSettings -Key 'AllowedReferers' '') -Defaults $defaultAllowedReferers

    $audioWindowSeconds = $defaultAudioWindowSeconds
    $audioWindowEntry = Get-SettingEntry -Table $workerSettings -Key 'AudioCacheWindowHours'
    if ($audioWindowEntry.Present -and $null -ne $audioWindowEntry.Value -and
        -not [string]::IsNullOrWhiteSpace([string]$audioWindowEntry.Value)) {
        $hours = 0.0
        if (-not [double]::TryParse([string]$audioWindowEntry.Value,
                [System.Globalization.NumberStyles]::Float,
                [System.Globalization.CultureInfo]::InvariantCulture,
                [ref]$hours) -or $hours -lt 0) {
            throw 'Cloudflare Worker: AudioCacheWindowHours must be a non-negative number.'
        }
        $audioWindowSeconds = [int][Math]::Round($hours * 3600.0)
    }

    $workersDevEntry = Get-SettingEntry -Table $workerSettings -Key 'EnableWorkersDev'
    $enableWorkersDev = $false
    if ($workersDevEntry.Present -and $workersDevEntry.Value -is [bool]) {
        $enableWorkersDev = [bool]$workersDevEntry.Value
    }

    $routesEntry = Get-SettingEntry -Table $workerSettings -Key 'CreateWorkerRoutes'
    $manageRoutes = $false
    $zoneName = ''
    $hostNames = [System.Collections.Generic.List[string]]::new()
    if ($routesEntry.Present -and ($routesEntry.Value -is [System.Collections.IDictionary])) {
        $manageRoutes = $true
        $zoneName = (Get-StringSetting -Table $routesEntry.Value -Key 'ZoneName' '').Trim()
        if ([string]::IsNullOrWhiteSpace($zoneName)) {
            throw 'Cloudflare Worker: ZoneName is required when CreateWorkerRoutes is enabled.'
        }
        $zoneNameLower = $zoneName.ToLowerInvariant()
        $hostNamesText = Get-StringSetting -Table $routesEntry.Value -Key 'HostNames' ''
        foreach ($candidate in @($hostNamesText -split '[;,]')) {
            $hostName = $candidate.Trim().ToLowerInvariant()
            if ($hostName -eq '') { continue }
            if ($hostName -match '[\s/:?#*]' -or -not $hostName.Contains('.')) {
                throw ("Cloudflare Worker: HostNames must be comma-separated plain host names such as repeaters.genxdev.net when CreateWorkerRoutes is enabled; got '{0}'." -f $candidate.Trim())
            }
            if ($hostName -ine $zoneNameLower -and -not $hostName.EndsWith('.' + $zoneNameLower)) {
                throw ("Cloudflare Worker: host name '{0}' must be inside Cloudflare zone '{1}'." -f $hostName, $zoneName)
            }
            if (-not $hostNames.Contains($hostName)) { $hostNames.Add($hostName) }
        }
        if ($hostNames.Count -eq 0) {
            throw 'Cloudflare Worker: at least one HostNames host name is required when CreateWorkerRoutes is enabled.'
        }
    }

    $defaultRepeaters = (Get-SettingEntry -Table $defaults -Key 'repeaters').Value
    $repeaterSettings = (Get-SettingEntry -Table $Settings -Key 'Repeaters').Value

    $repeaterDefinitions = @(
        @{ Id = 'pi2nos'; ProfileKey = 'PI2NOS'; FallbackPrefix = '/pi2nos/'; FallbackUpstream = 'https://pi2nos.hamnet.nl/' },
        @{ Id = 'pi3utr'; ProfileKey = 'PI3UTR'; FallbackPrefix = '/pi3utr/'; FallbackUpstream = 'https://pi3utr.hamnet.nl/' }
    )

    $repeaterEntries = [System.Collections.Generic.List[object]]::new()
    $seenPrefixes = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)

    foreach ($definition in $repeaterDefinitions) {
        $defaultEntry = (Get-SettingEntry -Table $defaultRepeaters -Key $definition.Id).Value
        $defaultPrefix = if ($defaultEntry -is [System.Collections.IDictionary]) {
            Get-StringSetting -Table $defaultEntry -Key 'prefix' $definition.FallbackPrefix
        } else {
            $definition.FallbackPrefix
        }
        $defaultUpstream = if ($defaultEntry -is [System.Collections.IDictionary]) {
            Get-StringSetting -Table $defaultEntry -Key 'upstream' $definition.FallbackUpstream
        } else {
            $definition.FallbackUpstream
        }

        $enabled = $true
        $prefixText = $defaultPrefix
        $upstreamText = $defaultUpstream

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
                    if ($prefixEntry.Present) { $prefixText = $prefixEntry.Value }
                    $upstreamText = Get-StringSetting -Table $entry.Value -Key 'UpstreamOrigin' $defaultUpstream
                }
                else {
                    $enabled = $false
                }
            }
        }

        if (-not $enabled) { continue }

        $prefix = ConvertTo-WorkerPrefix -Value $prefixText -RepeaterId $definition.Id -DefaultPrefix $defaultPrefix
        $upstream = ConvertTo-WorkerUpstream -Value $upstreamText -RepeaterId $definition.Id
        if (-not $seenPrefixes.Add($prefix)) {
            throw ("Cloudflare Worker: duplicate LocalApiProxyPrefix '{0}' for repeater '{1}'." -f $prefix, $definition.Id)
        }

        $repeaterEntries.Add([ordered]@{
                id       = $definition.Id
                prefix   = $prefix
                upstream = $upstream
            })
    }

    if ($repeaterEntries.Count -eq 0) {
        throw 'Cloudflare Worker: at least one repeater must be enabled.'
    }

    $aprsSettings = (Get-SettingEntry -Table $Settings -Key 'Aprs').Value
    $aprsConfig = (Get-SettingEntry -Table $defaults -Key 'aprs').Value
    if (-not ($aprsConfig -is [System.Collections.IDictionary])) {
        throw "Cloudflare Worker: defaults file '$defaultsPath' is missing the aprs section."
    }

    $defaultSources = @((Get-SettingEntry -Table $aprsConfig -Key 'sources').Value)
    $aprsHost = 'rotate.aprs2.net'
    $aprsPort = 14580
    $aprsCallsign = 'pc7x'
    $netherlandsFilter = 'r/52/05/300'
    $caribbeanFilter = 'r/12/-69/165'
    if ($defaultSources.Count -gt 0 -and $defaultSources[0] -is [System.Collections.IDictionary]) {
        $aprsHost = Get-StringSetting -Table $defaultSources[0] -Key 'host' $aprsHost
        $portText = Get-StringSetting -Table $defaultSources[0] -Key 'port' $aprsPort
        $parsedPort = 0
        if ([int]::TryParse($portText, [ref]$parsedPort) -and $parsedPort -gt 0 -and $parsedPort -le 65535) {
            $aprsPort = $parsedPort
        }
        $netherlandsFilter = Get-StringSetting -Table $defaultSources[0] -Key 'filter' $netherlandsFilter
    }
    if ($defaultSources.Count -gt 1 -and $defaultSources[1] -is [System.Collections.IDictionary]) {
        $caribbeanFilter = Get-StringSetting -Table $defaultSources[1] -Key 'filter' $caribbeanFilter
    }

    if ($aprsSettings -is [System.Collections.IDictionary]) {
        $aprsHost = (Get-StringSetting -Table $aprsSettings -Key 'Host' $aprsHost).Trim()
        if ([string]::IsNullOrWhiteSpace($aprsHost)) {
            throw 'Cloudflare Worker: APRS-IS server host is required.'
        }
        $portEntry = Get-SettingEntry -Table $aprsSettings -Key 'Port'
        if ($portEntry.Present -and $null -ne $portEntry.Value -and
            -not [string]::IsNullOrWhiteSpace([string]$portEntry.Value)) {
            $parsedPort = 0
            if (-not [int]::TryParse([string]$portEntry.Value, [ref]$parsedPort) -or
                $parsedPort -le 0 -or $parsedPort -gt 65535) {
                throw 'Cloudflare Worker: APRS-IS server port must be between 1 and 65535.'
            }
            $aprsPort = $parsedPort
        }
        $aprsCallsign = (Get-StringSetting -Table $aprsSettings -Key 'Callsign' $aprsCallsign).Trim()
        if ([string]::IsNullOrWhiteSpace($aprsCallsign)) {
            throw 'Cloudflare Worker: APRS login callsign is required.'
        }
        $netherlandsFilter = (Get-StringSetting -Table $aprsSettings -Key 'NetherlandsFilter' $netherlandsFilter).Trim()
        $caribbeanFilter = (Get-StringSetting -Table $aprsSettings -Key 'CaribbeanFilter' $caribbeanFilter).Trim()
    }

    $sources = [System.Collections.Generic.List[object]]::new()
    $sourceFilters = @($netherlandsFilter, $caribbeanFilter)
    for ($sourceIndex = 0; $sourceIndex -lt $sourceFilters.Count; $sourceIndex++) {
        $filter = [string]$sourceFilters[$sourceIndex]
        if ([string]::IsNullOrWhiteSpace($filter)) { continue }

        $sources.Add([ordered]@{
                host     = $aprsHost
                port     = $aprsPort
                filter   = $filter
                callsign = $aprsCallsign
            })
    }

    if ($sources.Count -eq 0) {
        throw 'Cloudflare Worker: at least one APRS-IS filter (Netherlands or Caribbean) must not be empty.'
    }

    $bannedStations = Read-JsonStringArray -Path (Join-Path $SourcePath 'config/bannedAPRSStations.json')
    $bannedTrackStations = Read-JsonStringArray -Path (Join-Path $SourcePath 'config/bannedAPRSTrackStations.json')

    $aprsConfig['sources'] = @($sources.ToArray())
    $aprsConfig['bannedAPRSStations'] = @($bannedStations)
    $aprsConfig['bannedAPRSTrackStations'] = @($bannedTrackStations)

    $workerConfig = [ordered]@{
        allowedOrigins  = @($allowedOrigins)
        allowedReferers = @($allowedReferers)
        cache           = [ordered]@{ audioWindowSeconds = $audioWindowSeconds }
        repeaters       = @($repeaterEntries.ToArray())
        aprs            = $aprsConfig
    }
    $configJson = $workerConfig | ConvertTo-Json -Depth 100 -Compress

    $routePatterns = @()
    if ($manageRoutes) {
        $patterns = [System.Collections.Generic.List[string]]::new()
        foreach ($hostName in $hostNames) {
            foreach ($repeater in $repeaterEntries) {
                foreach ($suffix in @('api/*', 'history/*', 'metadata/*', 'repeater-info.json')) {
                    $pattern = $hostName + $repeater['prefix'] + $suffix
                    if (-not $patterns.Contains($pattern)) { $patterns.Add($pattern) }
                }
            }
        }
        $routePatterns = @($patterns.ToArray())
    }

    return [PSCustomObject]@{
        SourcePath         = $SourcePath
        WorkerName         = $workerName
        AccountId          = $accountId
        ApiToken           = $apiToken
        AllowedOrigins     = @($allowedOrigins)
        AllowedReferers    = @($allowedReferers)
        AudioWindowSeconds = $audioWindowSeconds
        EnableWorkersDev   = $enableWorkersDev
        ManageRoutes       = $manageRoutes
        ZoneName           = $zoneName
        HostNames          = @($hostNames.ToArray())
        RoutePatterns      = @($routePatterns)
        Repeaters          = @($repeaterEntries.ToArray())
        ConfigJson         = $configJson
    }
}

function Format-CloudflareApiErrors {
    param($Json, [string]$FallbackText = '')

    $messages = [System.Collections.Generic.List[string]]::new()
    if ($Json -is [System.Collections.IDictionary]) {
        $errorsEntry = Get-SettingEntry -Table $Json -Key 'errors'
        if ($errorsEntry.Present) {
            foreach ($errorItem in @($errorsEntry.Value)) {
                if ($errorItem -is [System.Collections.IDictionary]) {
                    $code = (Get-SettingEntry -Table $errorItem -Key 'code').Value
                    $message = (Get-StringSetting -Table $errorItem -Key 'message' '')
                    if ($null -ne $code -or $message -ne '') {
                        $messages.Add(("{0}: {1}" -f $code, $message).Trim())
                    }
                }
                elseif ($null -ne $errorItem) {
                    $messages.Add([string]$errorItem)
                }
            }
        }
    }

    if ($messages.Count -eq 0 -and -not [string]::IsNullOrWhiteSpace($FallbackText)) {
        $text = $FallbackText.Trim()
        if ($text.Length -gt 400) { $text = $text.Substring(0, 400) }
        $messages.Add($text)
    }

    return ($messages -join '; ')
}

function Invoke-CloudflareApi {
    param(
        [Parameter(Mandatory)][ValidateSet('GET', 'POST', 'PUT', 'PATCH', 'DELETE')][string]$Method,
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$ApiToken,
        [hashtable]$Query = $null,
        $Body = $null
    )

    $uri = $script:CloudflareApiBase + $Path
    if ($null -ne $Query -and $Query.Count -gt 0) {
        $queryParts = foreach ($key in $Query.Keys) {
            ([Uri]::EscapeDataString([string]$key) + '=' + [Uri]::EscapeDataString([string]$Query[$key]))
        }
        $uri += '?' + (@($queryParts) -join '&')
    }

    $headers = @{
        Authorization = 'Bearer ' + $ApiToken
        'User-Agent'  = $script:CloudflareWorkerUserAgent
        Accept        = 'application/json'
    }
    $requestParameters = @{
        Method              = $Method
        Uri                 = $uri
        Headers             = $headers
        SkipHttpErrorCheck  = $true
        TimeoutSec          = 60
        ErrorAction         = 'Stop'
    }
    if ($null -ne $Body) {
        $requestParameters.ContentType = 'application/json; charset=utf-8'
        $requestParameters.Body = ($Body | ConvertTo-Json -Depth 50 -Compress)
    }

    $response = Invoke-WebRequest @requestParameters
    $text = [string]$response.Content
    $json = $null
    if (-not [string]::IsNullOrWhiteSpace($text)) {
        try { $json = $text | ConvertFrom-Json -AsHashtable -Depth 100 } catch { $json = $null }
    }

    $success = $false
    if ($json -is [System.Collections.IDictionary]) {
        $successEntry = Get-SettingEntry -Table $json -Key 'success'
        if ($successEntry.Present) { $success = [bool]$successEntry.Value }
    }

    if ([int]$response.StatusCode -lt 200 -or [int]$response.StatusCode -ge 300 -or -not $success) {
        $details = Format-CloudflareApiErrors -Json $json -FallbackText $text
        throw ("Cloudflare API {0} {1} failed (HTTP {2}): {3}" -f $Method, $Path, [int]$response.StatusCode, $details)
    }

    return $json
}

function Test-CloudflareWorkerExists {
    param([string]$AccountId, [string]$WorkerName, [string]$ApiToken)

    $response = Invoke-CloudflareApi -Method 'GET' -Path "/accounts/$AccountId/workers/scripts" -ApiToken $ApiToken
    $resultEntry = Get-SettingEntry -Table $response -Key 'result'
    foreach ($script in @($resultEntry.Value)) {
        if ($script -is [System.Collections.IDictionary]) {
            $identifier = Get-StringSetting -Table $script -Key 'id' ''
            if ($identifier -eq $WorkerName) { return $true }
        }
    }
    return $false
}

function Send-CloudflareWorkerUpload {
    param(
        [string]$AccountId,
        [string]$WorkerName,
        [string]$ApiToken,
        [string]$MetadataJson,
        [object[]]$Modules
    )

    $client = [System.Net.Http.HttpClient]::new()
    $client.Timeout = [TimeSpan]::FromSeconds(120)
    $request = $null
    $response = $null

    try {
        $multipart = [System.Net.Http.MultipartFormDataContent]::new()
        $metadataContent = [System.Net.Http.StringContent]::new(
            $MetadataJson, [System.Text.Encoding]::UTF8, 'application/json')
        [void]$multipart.Add($metadataContent)
        $metadataContent.Headers.ContentDisposition =
            [System.Net.Http.Headers.ContentDispositionHeaderValue]::Parse('form-data; name="metadata"')

        foreach ($module in $Modules) {
            $stream = [System.IO.File]::OpenRead($module.FullName)
            $part = [System.Net.Http.StreamContent]::new($stream)
            $part.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('application/javascript+module')
            [void]$multipart.Add($part)
            $escapedName = ([string]$module.Name).Replace('\', '\\').Replace('"', '\"')
            $part.Headers.ContentDisposition =
                [System.Net.Http.Headers.ContentDispositionHeaderValue]::Parse(
                    'form-data; name="' + $escapedName + '"; filename="' + $escapedName + '"')
        }

        $uri = "$($script:CloudflareApiBase)/accounts/$AccountId/workers/scripts/$WorkerName"
        $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Put, $uri)
        $request.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $ApiToken)
        [void]$request.Headers.TryAddWithoutValidation('User-Agent', $script:CloudflareWorkerUserAgent)
        $request.Content = $multipart

        $response = $client.SendAsync($request).GetAwaiter().GetResult()
        $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $json = $null
        if (-not [string]::IsNullOrWhiteSpace($body)) {
            try { $json = $body | ConvertFrom-Json -AsHashtable -Depth 100 } catch { $json = $null }
        }

        $success = $false
        if ($json -is [System.Collections.IDictionary]) {
            $successEntry = Get-SettingEntry -Table $json -Key 'success'
            if ($successEntry.Present) { $success = [bool]$successEntry.Value }
        }

        if ([int]$response.StatusCode -lt 200 -or [int]$response.StatusCode -ge 300 -or -not $success) {
            $details = Format-CloudflareApiErrors -Json $json -FallbackText $body
            throw ("Cloudflare Worker upload failed (HTTP {0}): {1}" -f [int]$response.StatusCode, $details)
        }

        return $json
    }
    finally {
        if ($null -ne $response) { $response.Dispose() }
        if ($null -ne $request) { $request.Dispose() }
        $client.Dispose()
    }
}

function Get-CloudflareWorkerModules {
    param([Parameter(Mandatory)][string]$SourcePath)

    $sourceDirectory = Join-Path $SourcePath 'src'
    if (-not (Test-Path -LiteralPath $sourceDirectory -PathType Container)) {
        throw "Cloudflare Worker: worker sources not found at '$sourceDirectory'. Run the build before deployment."
    }

    $entryPath = Join-Path $sourceDirectory $script:CloudflareWorkerEntryModule
    if (-not (Test-Path -LiteralPath $entryPath -PathType Leaf)) {
        throw "Cloudflare Worker: entry module '$($script:CloudflareWorkerEntryModule)' not found in '$sourceDirectory'."
    }

    $modules = @(Get-ChildItem -LiteralPath $sourceDirectory -Recurse -File -Filter '*.js' |
        Sort-Object FullName |
        ForEach-Object {
            [PSCustomObject]@{
                FullName = $_.FullName
                Name     = [IO.Path]::GetRelativePath($sourceDirectory, $_.FullName).Replace('\', '/')
            }
        })

    if ($modules.Count -eq 0) {
        throw "Cloudflare Worker: no JavaScript modules found in '$sourceDirectory'."
    }

    return , $modules
}

function Sync-CloudflareWorkerRoutes {
    param(
        [Parameter(Mandatory)]$Plan
    )

    $zonesResponse = Invoke-CloudflareApi -Method 'GET' -Path '/zones' `
        -ApiToken $Plan.ApiToken -Query @{ name = $Plan.ZoneName }
    $zoneResult = @((Get-SettingEntry -Table $zonesResponse -Key 'result').Value)

    $namedZones = @($zoneResult | Where-Object {
            $_ -is [System.Collections.IDictionary] -and
            (Get-StringSetting -Table $_ -Key 'name' '') -ieq $Plan.ZoneName
        })
    $matchingZones = @($namedZones | Where-Object {
            $account = (Get-SettingEntry -Table $_ -Key 'account').Value
            $zoneAccountId = Get-StringSetting -Table $account -Key 'id' ''
            $zoneAccountId -eq $Plan.AccountId
        })
    if ($matchingZones.Count -eq 0) {
        throw ("Cloudflare Worker: zone '{0}' was not found in account {1} for the configured API token." -f $Plan.ZoneName, $Plan.AccountId)
    }
    if ($matchingZones.Count -gt 1) {
        throw ("Cloudflare Worker: zone '{0}' matched multiple zones; check the API token permissions." -f $Plan.ZoneName)
    }

    $zoneId = Get-StringSetting -Table $matchingZones[0] -Key 'id' ''
    if ([string]::IsNullOrWhiteSpace($zoneId)) {
        throw ("Cloudflare Worker: zone '{0}' did not return an id." -f $Plan.ZoneName)
    }

    $routesResponse = Invoke-CloudflareApi -Method 'GET' -Path "/zones/$zoneId/workers/routes" -ApiToken $Plan.ApiToken
    $existingRoutes = @((Get-SettingEntry -Table $routesResponse -Key 'result').Value |
        Where-Object { $_ -is [System.Collections.IDictionary] })

    $created = 0
    $updated = 0
    $unchanged = 0

    foreach ($pattern in @($Plan.RoutePatterns)) {
        $existing = $existingRoutes |
            Where-Object { (Get-StringSetting -Table $_ -Key 'pattern' '') -ieq $pattern } |
            Select-Object -First 1

        if ($null -ne $existing) {
            $existingScript = Get-StringSetting -Table $existing -Key 'script' ''
            if ($existingScript -eq $Plan.WorkerName) {
                $unchanged++
                continue
            }
            $routeId = Get-StringSetting -Table $existing -Key 'id' ''
            if ([string]::IsNullOrWhiteSpace($routeId)) {
                throw ("Cloudflare Worker: existing route '{0}' has no id." -f $pattern)
            }
            [void](Invoke-CloudflareApi -Method 'PUT' -Path "/zones/$zoneId/workers/routes/$routeId" `
                    -ApiToken $Plan.ApiToken -Body ([ordered]@{ pattern = $pattern; script = $Plan.WorkerName }))
            Write-Host ("Cloudflare Worker route updated: {0} (was {1})" -f $pattern, $existingScript)
            $updated++
            continue
        }

        [void](Invoke-CloudflareApi -Method 'POST' -Path "/zones/$zoneId/workers/routes" `
                -ApiToken $Plan.ApiToken -Body ([ordered]@{ pattern = $pattern; script = $Plan.WorkerName }))
        Write-Host ("Cloudflare Worker route created: {0}" -f $pattern)
        $created++
    }

    Write-Host ("Cloudflare Worker routes on zone '{0}': {1} created, {2} updated, {3} unchanged." -f `
            $Plan.ZoneName, $created, $updated, $unchanged)
}

function Enable-CloudflareWorkerSubdomain {
    param([Parameter(Mandatory)]$Plan)

    try {
        [void](Invoke-CloudflareApi -Method 'POST' `
                -Path "/accounts/$($Plan.AccountId)/workers/scripts/$($Plan.WorkerName)/subdomain" `
                -ApiToken $Plan.ApiToken `
                -Body ([ordered]@{ enabled = $true; previews_enabled = $false }))
        Write-Host ("Cloudflare Worker workers.dev subdomain enabled for '{0}'." -f $Plan.WorkerName)
    }
    catch {
        Write-Warning ("Cloudflare Worker: could not enable workers.dev subdomain: {0}" -f $_.Exception.Message)
    }
}

function Publish-CloudflareWorker {
    param(
        [Parameter(Mandatory)]$Settings,
        [Parameter(Mandatory)][string]$SourcePath,
        [string]$ProfileName = ''
    )

    $plan = ConvertTo-CloudflareWorkerDeploymentPlan -Settings $Settings -SourcePath $SourcePath -ProfileName $ProfileName
    $modules = Get-CloudflareWorkerModules -SourcePath $SourcePath

    $bindings = @(
        [ordered]@{ type = 'plain_text'; name = 'WORKER_CONFIG'; text = $plan.ConfigJson },
        [ordered]@{ type = 'durable_object_namespace'; name = 'LIVE_EVENTS'; class_name = 'LiveEventsDurableObject' },
        [ordered]@{ type = 'durable_object_namespace'; name = 'APRS'; class_name = 'AprsDurableObject' },
        [ordered]@{ type = 'durable_object_namespace'; name = 'FLV_RELAY'; class_name = 'FlvRelayDurableObject' }
    )

    Write-Host ("Cloudflare Worker: publishing '{0}' to account {1}..." -f $plan.WorkerName, $plan.AccountId)
    $exists = Test-CloudflareWorkerExists -AccountId $plan.AccountId -WorkerName $plan.WorkerName -ApiToken $plan.ApiToken

    $metadata = [ordered]@{
        main_module        = $script:CloudflareWorkerEntryModule
        compatibility_date = $script:CloudflareWorkerCompatibilityDate
        bindings           = @($bindings)
    }
    if (-not $exists) {
        $metadata['migrations'] = [ordered]@{
            new_tag            = $script:CloudflareWorkerMigrationTag
            new_sqlite_classes = @($script:CloudflareWorkerDurableObjectClasses)
        }
    }

    $metadataJson = $metadata | ConvertTo-Json -Depth 100 -Compress
    try {
        [void](Send-CloudflareWorkerUpload -AccountId $plan.AccountId -WorkerName $plan.WorkerName `
                -ApiToken $plan.ApiToken -MetadataJson $metadataJson -Modules $modules)
    }
    catch {
        $uploadError = $_.Exception.Message
        if (-not $exists -or
            $uploadError -notmatch '(?is)(migrat|durable|class|flvrelaydurableobject)') {
            throw
        }

        Write-Host 'Cloudflare Worker: applying Durable Object migration for the FLV relay class...'
        $migrationMetadata = [ordered]@{
            main_module        = $script:CloudflareWorkerEntryModule
            compatibility_date = $script:CloudflareWorkerCompatibilityDate
            bindings           = @($bindings)
            migrations         = [ordered]@{
                old_tag            = $script:CloudflareWorkerMigrationTag
                new_tag            = $script:CloudflareWorkerUpdateMigrationTag
                new_sqlite_classes = @($script:CloudflareWorkerUpdateAddedClasses)
            }
        }
        $migrationJson = $migrationMetadata | ConvertTo-Json -Depth 100 -Compress
        [void](Send-CloudflareWorkerUpload -AccountId $plan.AccountId -WorkerName $plan.WorkerName `
                -ApiToken $plan.ApiToken -MetadataJson $migrationJson -Modules $modules)
    }
    Write-Host ("Cloudflare Worker: {0} '{1}' with {2} module(s)." -f `
        $(if ($exists) { 'updated' } else { 'created' }), $plan.WorkerName, $modules.Count)

    if ($plan.ManageRoutes) {
        Sync-CloudflareWorkerRoutes -Plan $plan
    }
    else {
        Write-Host 'Cloudflare Worker routes: skipped (CreateWorkerRoutes is disabled).'
    }

    if ($plan.EnableWorkersDev) {
        Enable-CloudflareWorkerSubdomain -Plan $plan
    }

    Write-Host ("Cloudflare Worker: deployment of '{0}' completed." -f $plan.WorkerName)
}
