<?php

require_once __DIR__ . '/../src/ApiConfig.php';
require_once __DIR__ . '/../src/ApiHttp.php';
require_once __DIR__ . '/../src/ApiCache.php';
require_once __DIR__ . '/../src/ApiProxy.php';
require_once __DIR__ . '/../src/RelayClient.php';
require_once __DIR__ . '/../src/AprsFeedStore.php';

try {
    $config = ApiConfig::load();
} catch (Throwable $error) {
    http_response_code(503);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode(['error' => 'invalid server config'], JSON_UNESCAPED_SLASHES);
    exit;
}

$method = ApiHttp::requestMethod();
$requestHeaders = ApiHttp::requestHeaders();
$allowedOrigins = $config['allowedOrigins'];
$allowedReferers = $config['allowedReferers'];

ApiHttp::handlePreflight($allowedOrigins, $requestHeaders);
ApiHttp::sendCorsHeaders($allowedOrigins, $requestHeaders);

$referer = trim((string) ($requestHeaders['referer'] ?? ''));
if ($referer !== '' && !ApiHttp::isRefererAllowed($referer, $allowedReferers)) {
    ApiHttp::sendError(403, 'forbidden');
}

$path = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
if (!is_string($path) || $path === '') {
    $path = '/';
}
$queryString = (string) ($_SERVER['QUERY_STRING'] ?? '');

$repeater = ApiConfig::findRepeater($config, $path);
if ($repeater === null) {
    ApiHttp::sendError(404, 'not found');
}

$remainder = (string) $repeater['remainder'];

if ($remainder === 'api/aprs/events' || $remainder === 'api/aprs/stations' || $remainder === 'api/aprs/health') {
    handleAprsRequest($config, $remainder);
    exit;
}

if (str_starts_with($remainder, 'api/aprs/')) {
    ApiHttp::sendError(404, 'not found');
}

if ($remainder === 'api/events') {
    if ($method !== 'GET') {
        header('Allow: GET');
        ApiHttp::sendError(405, 'method not allowed');
    }
    RelayClient::stream($config, 'LIVE', (string) $repeater['id']);
}

if ($remainder === 'api/live/flv') {
    if ($method !== 'GET') {
        header('Allow: GET');
        ApiHttp::sendError(405, 'method not allowed');
    }
    RelayClient::stream($config, 'FLV', (string) $repeater['id']);
}

if (str_contains($remainder, '\\') ||
    in_array('.', explode('/', $remainder), true) ||
    in_array('..', explode('/', $remainder), true)) {
    ApiHttp::sendError(404, 'not found');
}

$isRepeaterInfo = $remainder === 'repeater-info.json';
$isApi = str_starts_with($remainder, 'api/');
$isHistory = str_starts_with($remainder, 'history/');
$isMetadata = str_starts_with($remainder, 'metadata/');

if (!$isRepeaterInfo && !$isApi && !$isHistory && !$isMetadata) {
    ApiHttp::sendError(404, 'not found');
}

$allowedMethods = $isApi ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD'];
if (!in_array($method, $allowedMethods, true)) {
    header('Allow: ' . implode(', ', $allowedMethods));
    ApiHttp::sendError(405, 'method not allowed');
}

if (!function_exists('curl_init')) {
    ApiHttp::sendError(503, 'php-curl unavailable');
}

$proxy = new ApiProxy($config);
$proxy->handle($repeater, $remainder, $queryString, $method, $requestHeaders);
exit;

function handleAprsRequest(array $config, string $remainder): void
{
    $stationExpiryMs = (int) ($config['stationExpiryMilliseconds'] ?? 900000);
    try {
        $store = new AprsFeedStore(
            $config['storagePath'] ?? (__DIR__ . '/../var/aprs-state.json'),
            (int) ($config['ringBufferSize'] ?? 500));
    } catch (Throwable $exception) {
        error_log('APRS store unavailable: ' . $exception->getMessage());
        ApiHttp::sendError(503, 'APRS store unavailable');
    }

    if ($remainder === 'api/aprs/events') {
        handleAprsEvents($config, $store, $stationExpiryMs);
        return;
    }

    if ($remainder === 'api/aprs/stations') {
        $readError = null;
        $data = readAprsStoreData($store, $readError);
        if ($data === null) {
            error_log('APRS stations store read failed: ' . (string) $readError);
            ApiHttp::sendError(503, 'APRS store unavailable', $readError);
        }
        $snapshot = $data['snapshot'] ?? [
            'event' => 'Proxy:stationList',
            'echolinkList' => [],
            'aprsQrvList' => [],
            'aprsTrackedList' => [],
        ];
        if (is_array($snapshot)) {
            $snapshot = filterAprsSnapshot($snapshot, (float) round(microtime(true) * 1000.0), $stationExpiryMs);
        }
        ApiHttp::sendJsonBody($snapshot, 200, ['Cache-Control' => 'no-cache']);
        return;
    }

    // api/aprs/health
    $readError = null;
    $data = readAprsStoreData($store, $readError);
    if ($data === null) {
        error_log('APRS health store read failed: ' . (string) $readError);
        ApiHttp::sendError(503, 'APRS store unavailable', $readError);
    }
    $ingestAliveAt = $data['ingestAliveAt'] ?? null;
    $ingestAliveAgeSeconds = null;
    if (is_string($ingestAliveAt) && $ingestAliveAt !== '') {
        $aliveTimestamp = strtotime($ingestAliveAt);
        if ($aliveTimestamp !== false) {
            $ingestAliveAgeSeconds = max(0, time() - $aliveTimestamp);
        }
    }
    ApiHttp::sendJsonBody([
        'updatedAt' => $data['updatedAt'] ?? null,
        'ingestAliveAt' => $ingestAliveAt,
        'ingestAliveAgeSeconds' => $ingestAliveAgeSeconds,
        'eventCount' => count($data['events'] ?? []),
        'hasSnapshot' => ($data['snapshot'] ?? null) !== null,
        'sources' => $data['sources'] ?? [],
    ]);
}

function handleAprsEvents(array $config, AprsFeedStore $store, int $stationExpiryMs): void
{
    $statePath = $store->getPath();
    $stateSignature = fileSignature($statePath);
    $initialError = null;
    $data = readAprsStoreData($store, $initialError);
    if ($data === null) {
        error_log('APRS events store read failed: ' . (string) $initialError);
        ApiHttp::sendError(503, 'APRS store unavailable', $initialError);
    }

    ApiHttp::disableOutputBuffering();
    header('Content-Type: text/event-stream');
    header('Cache-Control: no-cache, no-transform');
    header('X-Accel-Buffering: no');

    $hasCursor = (isset($_SERVER['HTTP_LAST_EVENT_ID']) && $_SERVER['HTTP_LAST_EVENT_ID'] !== '') || isset($_GET['since']);
    $lastEventId = 0;
    if (isset($_SERVER['HTTP_LAST_EVENT_ID']) && $_SERVER['HTTP_LAST_EVENT_ID'] !== '') {
        $lastEventId = (int) $_SERVER['HTTP_LAST_EVENT_ID'];
    }
    if ($lastEventId === 0 && isset($_GET['since'])) {
        $lastEventId = (int) $_GET['since'];
    }

    $latestEventId = ((int) ($data['nextEventId'] ?? 1)) - 1;
    if (!$hasCursor) {
        $lastEventId = $latestEventId;
    }

    echo "retry: 1000\n\n";
    if (isset($data['snapshot']) && is_array($data['snapshot'])) {
        $snapshot = filterAprsSnapshot(
            $data['snapshot'],
            (float) round(microtime(true) * 1000.0),
            $stationExpiryMs);
        echo 'id: ' . $latestEventId . "\ndata: " . encodeAprsJson($snapshot) . "\n\n";
        ApiHttp::flushOutput();
    }

    $heartbeatSeconds = max(1, (int) ($config['heartbeatSeconds'] ?? 20));
    $pollMicroseconds = max(50000, (int) ($config['ssePollMicroseconds'] ?? 500000));
    $maxDurationSeconds = (int) ($config['sseMaxDurationSeconds'] ?? 25);
    $startedAt = time();
    $lastHeartbeat = time();
    $lastStoreErrorLogAt = 0.0;

    while (!connection_aborted()) {
        if ($maxDurationSeconds > 0 && time() - $startedAt >= $maxDurationSeconds) {
            break;
        }

        $signature = fileSignature($statePath);
        if ($signature !== $stateSignature) {
            $readError = null;
            $updated = readAprsStoreData($store, $readError);
            if ($updated !== null) {
                $data = $updated;
                $stateSignature = $signature;
            } elseif ($readError !== null && microtime(true) - $lastStoreErrorLogAt >= 10.0) {
                $lastStoreErrorLogAt = microtime(true);
                error_log('APRS SSE store read failed: ' . $readError);
            }
        }
        $nowMs = (float) round(microtime(true) * 1000.0);

        if ($data !== null) {
            foreach (($data['events'] ?? []) as $event) {
                if (!is_array($event)) {
                    continue;
                }
                if (($event['id'] ?? 0) > $lastEventId) {
                    $lastEventId = (int) $event['id'];
                    if ((float) ($event['at'] ?? 0) < $nowMs - $stationExpiryMs) {
                        continue;
                    }
                    $payload = $event['payload'] ?? null;
                    if (!is_array($payload)) {
                        continue;
                    }
                    if (($payload['event'] ?? null) === 'Proxy:stationList') {
                        $payload = filterAprsSnapshot($payload, $nowMs, $stationExpiryMs);
                    }
                    echo 'id: ' . $lastEventId . "\ndata: " . encodeAprsJson($payload) . "\n\n";
                    ApiHttp::flushOutput();
                }
            }
        }

        if (time() - $lastHeartbeat >= $heartbeatSeconds) {
            $lastHeartbeat = time();
            echo ": keepalive\n\n";
            ApiHttp::flushOutput();
        }

        usleep($pollMicroseconds);
    }
}

function filterAprsSnapshot(array $snapshot, float $nowMs, int $expiryMs): array
{
    $minimumMom = $nowMs - $expiryMs;
    foreach (['aprsQrvList', 'aprsTrackedList'] as $key) {
        if (!isset($snapshot[$key]) || !is_array($snapshot[$key])) {
            continue;
        }
        $snapshot[$key] = array_values(array_filter($snapshot[$key], static function ($station) use ($minimumMom): bool {
            return is_array($station) && isset($station['mom']) && (float) $station['mom'] >= $minimumMom;
        }));
    }
    return $snapshot;
}

function readAprsStoreData(AprsFeedStore $store, ?string &$error = null): ?array
{
    try {
        $data = $store->read();
        return is_array($data) ? $data : null;
    } catch (Throwable $exception) {
        $error = $exception->getMessage();
        return null;
    }
}

function encodeAprsJson(mixed $value): string
{
    $encoded = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    return $encoded === false ? '{}' : $encoded;
}

function fileSignature(string $path): string
{
    clearstatcache(true, $path);
    return (string) @filemtime($path) . ':' . (string) @filesize($path) . ':' . (string) @fileinode($path);
}
