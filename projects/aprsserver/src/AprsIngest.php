<?php

require_once __DIR__ . '/AprsFeedStore.php';
require_once __DIR__ . '/AprsStationTracker.php';

class AprsIngest
{
    private const MaxSourceLineLength = 8192;

    private AprsFeedStore $store;
    private AprsStationTracker $tracker;
    private array $config;
    private array $state = [];
    private bool $dirty = false;
    private bool $snapshotDirty = false;
    private float $lastFlushAt = 0.0;
    private float $lastSaveErrorLogAt = 0.0;
    private int $lastAliveTouch = 0;
    private int $ringBufferSize = 500;
    private float $flushIntervalSeconds = 0.2;
    private int $connectTimeoutSeconds = 5;
    private int $sourceIdleTimeoutSeconds = 300;
    private int $sourceMaxAgeSeconds = 21600;
    private int $reconnectBackoffSeconds = 5;
    private int $reconnectBackoffMaxSeconds = 60;
    private array $streams = [];
    private array $buffers = [];
    private array $sourceStatus = [];
    private array $nextConnectAt = [];
    private array $backoff = [];
    private array $connectedAt = [];
    private array $lastDataAt = [];

    public function __construct(array $config)
    {
        $this->config = $config;
        $this->ringBufferSize = max(1, (int) ($config['ringBufferSize'] ?? 500));
        $this->flushIntervalSeconds = max(0.05, ((int) ($config['flushIntervalMilliseconds'] ?? 200)) / 1000.0);
        $this->connectTimeoutSeconds = max(1, (int) ($config['connectTimeoutSeconds'] ?? 5));
        $this->sourceIdleTimeoutSeconds = max(0, (int) ($config['sourceIdleTimeoutSeconds'] ?? 300));
        $this->sourceMaxAgeSeconds = max(0, (int) ($config['sourceMaxAgeSeconds'] ?? 21600));
        $this->reconnectBackoffSeconds = max(1, (int) ($config['reconnectBackoffSeconds'] ?? 5));
        $this->reconnectBackoffMaxSeconds = max($this->reconnectBackoffSeconds, (int) ($config['reconnectBackoffMaximumSeconds'] ?? 60));

        $this->store = new AprsFeedStore($config['storagePath'] ?? (__DIR__ . '/../var/aprs-state.json'), $this->ringBufferSize);
        $this->tracker = new AprsStationTracker($config);
        $this->state = $this->store->read();

        if (!isset($this->state['tracker'])) {
            $this->state['tracker'] = $this->tracker->emptyState();
        }

        $nowMs = (float) round(microtime(true) * 1000.0);
        $this->tracker->cleanup($this->state['tracker'], $nowMs);
        $this->state['snapshot'] = $this->tracker->buildSnapshot($this->state['tracker'], $nowMs);
        $this->state['updatedAt'] = gmdate('c');
        $this->snapshotDirty = false;
        $this->dirty = true;
        $this->flush();
    }

    public function run(): void
    {
        $sources = $this->config['sources'] ?? [];
        if (!is_array($sources) || count($sources) === 0) {
            throw new RuntimeException('No APRS-IS sources configured');
        }

        $this->streams = [];
        $this->buffers = [];
        $this->sourceStatus = [];
        $this->nextConnectAt = [];
        $this->backoff = [];
        $this->connectedAt = [];
        $this->lastDataAt = [];

        foreach ($sources as $index => $source) {
            $key = 'source-' . $index;
            $this->sourceStatus[$key] = [
                'source' => $key,
                'host' => (string) ($source['host'] ?? ''),
                'port' => (int) ($source['port'] ?? 0),
                'filter' => (string) ($source['filter'] ?? ''),
                'connected' => false,
                'connectedAt' => null,
                'lastDataAt' => null,
                'lastError' => null,
            ];
        }
        $this->updateSources();

        $lastCleanup = time();

        try {
            while (true) {
                $now = microtime(true);

                foreach ($sources as $index => $source) {
                    $key = 'source-' . $index;
                    if (isset($this->streams[$key])) continue;
                    if ($now < ($this->nextConnectAt[$key] ?? 0.0)) continue;
                    try {
                        $this->attemptConnect($key, $source);
                    } catch (Throwable $error) {
                        $this->updateSourceStatus($key, ['lastError' => $error->getMessage()]);
                        $this->log("APRS-IS connect error on {$key}: " . $error->getMessage());
                        $this->scheduleReconnect($key);
                    }
                }

                $this->checkSourceHealth();

                if (count($this->streams) > 0) {
                    $read = array_values($this->streams);
                    $write = null;
                    $except = null;
                    $timeoutMicroseconds = $this->dirty ? 100000 : 500000;
                    $changed = @stream_select(
                        $read,
                        $write,
                        $except,
                        intdiv($timeoutMicroseconds, 1000000),
                        $timeoutMicroseconds % 1000000);

                    if ($changed === false) {
                        usleep(100000);
                    } elseif ($changed > 0) {
                        foreach ($read as $stream) {
                            $key = array_search($stream, $this->streams, true);
                            if ($key === false) continue;
                            $this->readStream((string) $key, $stream);
                        }
                    }
                } else {
                    usleep(200000);
                }

                if (time() - $lastCleanup >= 30) {
                    $lastCleanup = time();
                    try {
                        $this->cleanup();
                    } catch (Throwable $error) {
                        $this->log('APRS cleanup failed: ' . $error->getMessage());
                    }
                }

                $this->touchAlive();
                $this->flushIfDue();
            }
        } finally {
            $this->closeAllStreams();
            $this->flush();
        }
    }

    private function attemptConnect(string $key, array $source): void
    {
        $host = (string) ($source['host'] ?? '');
        $port = (int) ($source['port'] ?? 0);
        if ($host === '' || $port <= 0) {
            $this->updateSourceStatus($key, ['lastError' => 'invalid source host or port']);
            $this->log("APRS-IS source {$key} has invalid host or port");
            $this->scheduleReconnect($key);
            return;
        }

        $stream = @stream_socket_client("tcp://{$host}:{$port}", $errno, $errstr, $this->connectTimeoutSeconds);
        if ($stream === false) {
            $error = trim((string) $errstr . ' (' . (int) $errno . ')');
            $this->updateSourceStatus($key, ['lastError' => $error]);
            $this->log("APRS-IS connect failed {$host}:{$port}: {$error}");
            $this->scheduleReconnect($key);
            return;
        }

        $callsign = (string) ($source['callsign'] ?? 'pc7x');
        $passcode = (string) ($source['passcode'] ?? '-1');
        $filter = (string) ($source['filter'] ?? '');
        $login = 'user ' . $callsign . ' ' . $passcode . ' pc7x.repeaters 1.0' .
            ($filter !== '' ? ' filter ' . $filter : '') . "\r\n";

        stream_set_timeout($stream, $this->connectTimeoutSeconds);
        $written = @fwrite($stream, $login);
        if ($written === false || $written < strlen($login)) {
            @fclose($stream);
            $this->updateSourceStatus($key, ['lastError' => 'login write failed']);
            $this->log("APRS-IS login write failed {$host}:{$port}");
            $this->scheduleReconnect($key);
            return;
        }

        stream_set_blocking($stream, false);

        $now = microtime(true);
        $this->streams[$key] = $stream;
        $this->buffers[$key] = '';
        $this->connectedAt[$key] = $now;
        $this->lastDataAt[$key] = $now;
        $this->nextConnectAt[$key] = 0.0;
        $this->backoff[$key] = 0;
        $this->updateSourceStatus($key, [
            'connected' => true,
            'connectedAt' => $now,
            'lastDataAt' => $now,
            'lastError' => null,
        ]);
        $this->log("APRS-IS connected {$host}:{$port}" . ($filter !== '' ? " filter {$filter}" : ''));
    }

    private function scheduleReconnect(string $key): void
    {
        $previous = $this->backoff[$key] ?? 0;
        $next = $previous > 0
            ? min($this->reconnectBackoffMaxSeconds, $previous * 2)
            : $this->reconnectBackoffSeconds;
        $this->backoff[$key] = $next;
        $this->nextConnectAt[$key] = microtime(true) + $next;
    }

    private function checkSourceHealth(): void
    {
        $now = microtime(true);

        foreach (array_keys($this->streams) as $key) {
            $key = (string) $key;

            if ($this->sourceIdleTimeoutSeconds > 0 &&
                $now - ($this->lastDataAt[$key] ?? $now) >= $this->sourceIdleTimeoutSeconds) {
                $this->disconnectSource($key, "no data for {$this->sourceIdleTimeoutSeconds}s");
                continue;
            }

            if ($this->sourceMaxAgeSeconds > 0 &&
                $now - ($this->connectedAt[$key] ?? $now) >= $this->sourceMaxAgeSeconds) {
                $this->disconnectSource($key, "connection age reached {$this->sourceMaxAgeSeconds}s");
            }
        }
    }

    private function disconnectSource(string $key, string $reason): void
    {
        if (!isset($this->streams[$key])) return;

        @fclose($this->streams[$key]);
        unset($this->streams[$key], $this->buffers[$key]);

        $status = $this->sourceStatus[$key] ?? [];
        $host = (string) ($status['host'] ?? '');
        $port = (int) ($status['port'] ?? 0);

        $this->updateSourceStatus($key, [
            'connected' => false,
            'connectedAt' => $this->connectedAt[$key] ?? null,
            'lastDataAt' => $this->lastDataAt[$key] ?? null,
            'lastError' => $reason,
        ]);
        unset($this->connectedAt[$key], $this->lastDataAt[$key]);
        $this->backoff[$key] = 0;
        $this->scheduleReconnect($key);
        $this->log("APRS-IS disconnected {$host}:{$port}: {$reason}");
    }

    private function readStream(string $key, mixed $stream): void
    {
        $data = @fread($stream, 65536);
        if ($data === false) {
            $this->disconnectSource($key, 'read failed');
            return;
        }

        if ($data === '') {
            $meta = stream_get_meta_data($stream);
            if ($meta['eof'] ?? false) {
                $this->disconnectSource($key, 'connection closed by peer');
            } elseif ($meta['timed_out'] ?? false) {
                $this->disconnectSource($key, 'read timeout');
            }
            return;
        }

        $this->lastDataAt[$key] = microtime(true);
        $buffer = ($this->buffers[$key] ?? '') . $data;

        while (($newline = strpos($buffer, "\n")) !== false) {
            $line = substr($buffer, 0, $newline);
            $buffer = substr($buffer, $newline + 1);
            try {
                $this->processLine($line);
            } catch (Throwable $error) {
                $this->log('APRS line processing failed: ' . $error->getMessage());
            }
        }

        if (strlen($buffer) > self::MaxSourceLineLength) {
            $this->log("APRS line buffer exceeded limit on {$key}, dropping buffer");
            $buffer = '';
        }

        $this->buffers[$key] = $buffer;
    }

    private function closeAllStreams(): void
    {
        foreach ($this->streams as $stream) {
            @fclose($stream);
        }

        $this->streams = [];
        $this->buffers = [];
        $this->connectedAt = [];
        $this->lastDataAt = [];
    }

    private function processLine(string $line): void
    {
        $nowMs = (float) round(microtime(true) * 1000.0);
        if (!isset($this->state['tracker'])) $this->state['tracker'] = $this->tracker->emptyState();

        $changed = false;
        $events = $this->tracker->processLine($line, $this->state['tracker'], $nowMs, $changed);
        if (!$changed && count($events) === 0) return;

        $nextId = (int) ($this->state['nextEventId'] ?? 1);
        $this->snapshotDirty = true;
        foreach ($events as $payload) {
            $this->state['events'][] = ['id' => $nextId++, 'at' => $nowMs, 'payload' => $payload];
        }
        $this->state['nextEventId'] = $nextId;
        $this->dirty = true;
    }

    private function cleanup(): void
    {
        $nowMs = (float) round(microtime(true) * 1000.0);
        if (!isset($this->state['tracker'])) return;
        if (!$this->tracker->cleanup($this->state['tracker'], $nowMs)) return;

        $this->state['snapshot'] = $this->tracker->buildSnapshot($this->state['tracker'], $nowMs);
        $this->snapshotDirty = false;
        $nextId = (int) ($this->state['nextEventId'] ?? 1);
        $this->state['events'] = [[
            'id' => $nextId,
            'at' => $nowMs,
            'payload' => $this->state['snapshot'],
        ]];
        $this->state['nextEventId'] = $nextId + 1;
        $this->state['updatedAt'] = gmdate('c');
        $this->dirty = true;
    }

    private function touchAlive(): void
    {
        $now = time();
        if ($now - $this->lastAliveTouch < 10) return;
        $this->lastAliveTouch = $now;
        $this->state['ingestAliveAt'] = gmdate('c');
        $this->updateSources();
    }

    private function updateSourceStatus(string $key, array $changes): void
    {
        if (!isset($this->sourceStatus[$key])) {
            $this->sourceStatus[$key] = [
                'source' => $key,
                'host' => '',
                'port' => 0,
                'filter' => '',
                'connected' => false,
                'connectedAt' => null,
                'lastDataAt' => null,
                'lastError' => null,
            ];
        }

        $this->sourceStatus[$key] = array_merge($this->sourceStatus[$key], $changes);
        $this->updateSources();
    }

    private function updateSources(): void
    {
        $entries = [];
        foreach ($this->sourceStatus as $key => $status) {
            if (isset($this->streams[$key])) {
                $status['connected'] = true;
                $status['connectedAt'] = $this->connectedAt[$key] ?? ($status['connectedAt'] ?? null);
            }
            if (isset($this->streams[$key]) && isset($this->lastDataAt[$key])) {
                $status['lastDataAt'] = $this->lastDataAt[$key];
            }

            $entries[] = [
                'source' => (string) ($status['source'] ?? $key),
                'host' => (string) ($status['host'] ?? ''),
                'port' => (int) ($status['port'] ?? 0),
                'filter' => (string) ($status['filter'] ?? ''),
                'connected' => (bool) ($status['connected'] ?? false),
                'connectedAt' => $this->formatTimestamp($status['connectedAt'] ?? null),
                'lastDataAt' => $this->formatTimestamp($status['lastDataAt'] ?? null),
                'lastError' => $status['lastError'] ?? null,
            ];
        }

        $this->state['sources'] = $entries;
        $this->dirty = true;
    }

    private function formatTimestamp(mixed $value): ?string
    {
        if (is_float($value) || is_int($value)) {
            return gmdate('c', (int) floor((float) $value));
        }
        if (is_string($value) && $value !== '') return $value;
        return null;
    }

    private function flushIfDue(): void
    {
        if (!$this->dirty) return;
        if (microtime(true) - $this->lastFlushAt < $this->flushIntervalSeconds) return;
        $this->flush();
    }

    private function flush(): void
    {
        if (!$this->dirty) return;
        $this->lastFlushAt = microtime(true);

        try {
            if ($this->snapshotDirty) {
                $nowMs = (float) round(microtime(true) * 1000.0);
                $this->state['snapshot'] = $this->tracker->buildSnapshot($this->state['tracker'], $nowMs);
                $this->state['updatedAt'] = gmdate('c');
                $this->snapshotDirty = false;
            }

            $events = $this->state['events'] ?? [];
            $lastSnapshotIndex = -1;
            foreach ($events as $index => $event) {
                if (($event['payload']['event'] ?? null) === 'Proxy:stationList') {
                    $lastSnapshotIndex = $index;
                }
            }
            if ($lastSnapshotIndex > 0) {
                $events = array_slice($events, $lastSnapshotIndex);
            }
            if (count($events) > $this->ringBufferSize) {
                $events = array_slice($events, -$this->ringBufferSize);
            }
            $this->state['events'] = $events;
            $this->store->save($this->state);
            $this->dirty = false;
        } catch (Throwable $error) {
            $now = microtime(true);
            if ($now - $this->lastSaveErrorLogAt >= 10.0) {
                $this->lastSaveErrorLogAt = $now;
                $this->log('APRS state save failed: ' . $error->getMessage());
            }
        }
    }

    private function log(string $message): void
    {
        fwrite(STDERR, '[' . gmdate('c') . '] ' . $message . "\n");
    }
}
