<?php

require_once __DIR__ . '/../src/AprsFeedStore.php';

$configFile = getenv('APRS_CONFIG') ?: (__DIR__ . '/../config/config.php');
$config = require $configFile;
if (!is_array($config)) {
    http_response_code(503);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode(['error' => 'invalid APRS config']);
    exit;
}

function sendCors(array $allowedOrigins): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') return;
    if (in_array('*', $allowedOrigins, true)) {
        header('Access-Control-Allow-Origin: *');
        return;
    }
    if (in_array($origin, $allowedOrigins, true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
    }
}

function encodeJson(mixed $value): string
{
    $encoded = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    return $encoded === false ? '{}' : $encoded;
}

function readStoreData(AprsFeedStore $store, ?string &$error = null): ?array
{
    try {
        $data = $store->read();
        return is_array($data) ? $data : null;
    } catch (Throwable $exception) {
        $error = $exception->getMessage();
        return null;
    }
}

function fileSignature(string $path): string
{
    clearstatcache(true, $path);
    return (string) @filemtime($path) . ':' . (string) @filesize($path) . ':' . (string) @fileinode($path);
}

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$origins = $config['allowedOrigins'] ?? ['*'];
$stationExpiryMs = (int) ($config['stationExpiryMilliseconds'] ?? 900000);

try {
    $store = new AprsFeedStore($config['storagePath'] ?? (__DIR__ . '/../var/aprs-state.json'), $config['ringBufferSize'] ?? 5000);
} catch (Throwable $exception) {
    error_log('APRS store unavailable: ' . $exception->getMessage());
    http_response_code(503);
    header('Content-Type: application/json; charset=UTF-8');
    echo encodeJson(['error' => 'APRS store unavailable']);
    exit;
}

function filterAprsSnapshot(array $snapshot, float $nowMs, int $expiryMs): array
{
    $minimumMom = $nowMs - $expiryMs;
    foreach (['aprsQrvList', 'aprsTrackedList'] as $key) {
        if (!isset($snapshot[$key]) || !is_array($snapshot[$key])) continue;
        $snapshot[$key] = array_values(array_filter($snapshot[$key], function ($station) use ($minimumMom): bool {
            return is_array($station) && isset($station['mom']) && (float) $station['mom'] >= $minimumMom;
        }));
    }
    return $snapshot;
}

if (str_ends_with($path, '/api/aprs/events')) {
    $statePath = $store->getPath();
    $stateSignature = fileSignature($statePath);
    $initialError = null;
    $data = readStoreData($store, $initialError);
    if ($data === null) {
        error_log('APRS events store read failed: ' . (string) $initialError);
        sendCors($origins);
        http_response_code(503);
        header('Content-Type: application/json; charset=UTF-8');
        echo encodeJson(['error' => 'APRS store unavailable', 'detail' => $initialError]);
        exit;
    }

    sendCors($origins);
    // Prevent PHP from appending default_charset to the SSE content type.
    @ini_set('default_charset', '');
    header('Content-Type: text/event-stream');
    header('Cache-Control: no-cache, no-transform');
    header('X-Accel-Buffering: no');
    @ini_set('zlib.output_compression', '0');
    @ini_set('output_buffering', '0');
    while (ob_get_level() > 0) {
        @ob_end_flush();
    }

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
        echo "id: " . $latestEventId . "\ndata: " . encodeJson($snapshot) . "\n\n";
        flush();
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
            $updated = readStoreData($store, $readError);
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
                if (!is_array($event)) continue;
                if (($event['id'] ?? 0) > $lastEventId) {
                    $lastEventId = (int) $event['id'];
                    if ((float) ($event['at'] ?? 0) < $nowMs - $stationExpiryMs) continue;
                    $payload = $event['payload'] ?? null;
                    if (!is_array($payload)) continue;
                    if (($payload['event'] ?? null) === 'Proxy:stationList') {
                        $payload = filterAprsSnapshot($payload, $nowMs, $stationExpiryMs);
                    }
                    echo "id: " . $lastEventId . "\ndata: " . encodeJson($payload) . "\n\n";
                    flush();
                }
            }
        }

        if (time() - $lastHeartbeat >= $heartbeatSeconds) {
            $lastHeartbeat = time();
            echo ": keepalive\n\n";
            flush();
        }

        usleep($pollMicroseconds);
    }

    exit;
}

if (str_ends_with($path, '/api/aprs/stations')) {
    sendCors($origins);
    header('Content-Type: application/json; charset=UTF-8');
    header('Cache-Control: no-cache');
    $readError = null;
    $data = readStoreData($store, $readError);
    if ($data === null) {
        error_log('APRS stations store read failed: ' . (string) $readError);
        http_response_code(503);
        echo encodeJson(['error' => 'APRS store unavailable', 'detail' => $readError]);
        exit;
    }
    $snapshot = $data['snapshot'] ?? [
        'event' => 'Proxy:stationList',
        'echolinkList' => [],
        'aprsQrvList' => [],
        'aprsTrackedList' => [],
    ];
    if (is_array($snapshot)) {
        $snapshot = filterAprsSnapshot(
            $snapshot,
            (float) round(microtime(true) * 1000.0),
            $stationExpiryMs);
    }
    echo encodeJson($snapshot);
    exit;
}

if (str_ends_with($path, '/api/aprs/health')) {
    sendCors($origins);
    header('Content-Type: application/json; charset=UTF-8');
    $readError = null;
    $data = readStoreData($store, $readError);
    if ($data === null) {
        error_log('APRS health store read failed: ' . (string) $readError);
        http_response_code(503);
        echo encodeJson(['error' => 'APRS store unavailable', 'detail' => $readError]);
        exit;
    }
    $ingestAliveAt = $data['ingestAliveAt'] ?? null;
    $ingestAliveAgeSeconds = null;
    if (is_string($ingestAliveAt) && $ingestAliveAt !== '') {
        $aliveTimestamp = strtotime($ingestAliveAt);
        if ($aliveTimestamp !== false) {
            $ingestAliveAgeSeconds = max(0, time() - $aliveTimestamp);
        }
    }
    echo encodeJson([
        'updatedAt' => $data['updatedAt'] ?? null,
        'ingestAliveAt' => $ingestAliveAt,
        'ingestAliveAgeSeconds' => $ingestAliveAgeSeconds,
        'eventCount' => count($data['events'] ?? []),
        'hasSnapshot' => ($data['snapshot'] ?? null) !== null,
        'sources' => $data['sources'] ?? [],
    ]);
    exit;
}

http_response_code(404);
header('Content-Type: application/json; charset=UTF-8');
echo json_encode(['error' => 'not found']);
