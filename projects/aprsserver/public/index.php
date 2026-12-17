<?php

require_once __DIR__ . '/../src/AprsFeedStore.php';

$configFile = getenv('APRS_CONFIG') ?: (__DIR__ . '/../config/config.php');
$config = require $configFile;
$store = new AprsFeedStore($config['storagePath'] ?? (__DIR__ . '/../var/aprs-state.json'), $config['ringBufferSize'] ?? 5000);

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

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$origins = $config['allowedOrigins'] ?? ['*'];
$stationExpiryMs = (int) ($config['stationExpiryMilliseconds'] ?? 900000);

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
    sendCors($origins);
    header('Content-Type: text/event-stream; charset=UTF-8');
    header('Cache-Control: no-cache');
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

    $data = $store->read();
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
        $encoded = json_encode($snapshot, JSON_UNESCAPED_SLASHES);
        echo "id: " . $latestEventId . "\ndata: " . $encoded . "\n\n";
        flush();
    }

    $heartbeatSeconds = $config['heartbeatSeconds'] ?? 20;
    $pollMicroseconds = $config['ssePollMicroseconds'] ?? 500000;
    $maxDurationSeconds = (int) ($config['sseMaxDurationSeconds'] ?? 25);
    $startedAt = time();
    $lastHeartbeat = time();
    $sources = $data['sources'] ?? [];

    while (!connection_aborted()) {
        if ($maxDurationSeconds > 0 && time() - $startedAt >= $maxDurationSeconds) {
            break;
        }

        $data = $store->read();
        $nowMs = (float) round(microtime(true) * 1000.0);

        foreach ($data['events'] as $event) {
            if (($event['id'] ?? 0) > $lastEventId) {
                $lastEventId = (int) $event['id'];
                if ((float) ($event['at'] ?? 0) < $nowMs - $stationExpiryMs) continue;
                $payload = $event['payload'];
                if (is_array($payload) && ($payload['event'] ?? null) === 'Proxy:stationList') {
                    $payload = filterAprsSnapshot($payload, $nowMs, $stationExpiryMs);
                }
                echo "id: " . $lastEventId . "\ndata: " . json_encode($payload, JSON_UNESCAPED_SLASHES) . "\n\n";
                flush();
            }
        }

        if (time() - $lastHeartbeat >= $heartbeatSeconds) {
            $lastHeartbeat = time();
            echo ": keepalive\n\n";
            flush();
        }

        if (isset($_GET['health']) && $_GET['health'] === '1') {
            $sources = $data['sources'] ?? [];
        }

        usleep((int) $pollMicroseconds);
    }

    exit;
}

if (str_ends_with($path, '/api/aprs/stations')) {
    sendCors($origins);
    header('Content-Type: application/json; charset=UTF-8');
    header('Cache-Control: no-cache');
    $data = $store->read();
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
    echo json_encode($snapshot, JSON_UNESCAPED_SLASHES);
    exit;
}

if (str_ends_with($path, '/api/aprs/health')) {
    sendCors($origins);
    header('Content-Type: application/json; charset=UTF-8');
    $data = $store->read();
    echo json_encode([
        'updatedAt' => $data['updatedAt'] ?? null,
        'ingestAliveAt' => $data['ingestAliveAt'] ?? null,
        'eventCount' => count($data['events'] ?? []),
        'hasSnapshot' => $data['snapshot'] !== null,
        'sources' => $data['sources'] ?? [],
    ], JSON_UNESCAPED_SLASHES);
    exit;
}

http_response_code(404);
header('Content-Type: application/json; charset=UTF-8');
echo json_encode(['error' => 'not found']);
