<?php

require_once __DIR__ . '/AprsFeedStore.php';
require_once __DIR__ . '/AprsStationTracker.php';

class AprsIngest
{
    private AprsFeedStore $store;
    private AprsStationTracker $tracker;
    private array $config;
    private array $state = [];
    private bool $dirty = false;
    private float $lastFlushAt = 0.0;
    private int $lastAliveTouch = 0;
    private int $ringBufferSize = 500;

    public function __construct(array $config)
    {
        $this->config = $config;
        $this->ringBufferSize = (int) ($config['ringBufferSize'] ?? 500);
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
        $this->dirty = true;
        $this->flush();
    }

    public function run(): void
    {
        $sources = $this->config['sources'] ?? [];
        if (count($sources) === 0) {
            throw new RuntimeException('No APRS-IS sources configured');
        }

        $streams = [];
        foreach ($sources as $index => $source) {
            $stream = $this->connectSource($source);
            if ($stream !== null) {
                $streams['source-' . $index] = $stream;
            }
        }

        if (count($streams) === 0) {
            throw new RuntimeException('Unable to connect to any APRS-IS source');
        }

        $lastCleanup = time();
        $lastReconnectAttempt = 0;
        $this->updateSources($sources, $streams);

        while (true) {
            if (count($streams) < count($sources) && time() - $lastReconnectAttempt >= 5) {
                $lastReconnectAttempt = time();
                $reconnected = false;
                foreach ($sources as $index => $source) {
                    $key = 'source-' . $index;
                    if (isset($streams[$key])) continue;
                    $stream = $this->connectSource($source);
                    if ($stream !== null) {
                        $streams[$key] = $stream;
                        $reconnected = true;
                    }
                }
                if ($reconnected) {
                    $this->updateSources($sources, $streams);
                }
            }

            if (count($streams) === 0) {
                $this->flushIfDue();
                sleep(5);
                continue;
            }

            $read = array_values($streams);
            $write = null;
            $except = null;
            $timeoutMicroseconds = $this->dirty ? 100000 : 5000000;
            $changed = @stream_select(
                $read,
                $write,
                $except,
                intdiv($timeoutMicroseconds, 1000000),
                $timeoutMicroseconds % 1000000);

            if ($changed === false) {
                usleep(100000);
                $this->flushIfDue();
                continue;
            }

            if ($changed > 0) {
                $disconnected = false;
                foreach ($read as $stream) {
                    $line = fgets($stream, 4096);
                    if ($line === false) {
                        $meta = stream_get_meta_data($stream);
                        if ($meta['eof'] ?? false) {
                            foreach ($streams as $key => $candidate) {
                                if ($candidate === $stream) {
                                    fclose($stream);
                                    unset($streams[$key]);
                                    $disconnected = true;
                                }
                            }
                        }
                        continue;
                    }

                    $this->processLine($line);
                }

                if ($disconnected) {
                    $this->updateSources($sources, $streams);
                }
            }

            if (time() - $lastCleanup >= 30) {
                $lastCleanup = time();
                $this->cleanup();
            }

            $this->touchAlive();
            $this->flushIfDue();
        }
    }

    private function connectSource(array $source): mixed
    {
        $host = $source['host'];
        $port = (int) $source['port'];
        $stream = @stream_socket_client("tcp://{$host}:{$port}", $errno, $errstr, 10);
        if ($stream === false) {
            fwrite(STDERR, "APRS-IS connect failed {$host}:{$port} {$errstr}\n");
            return null;
        }

        stream_set_timeout($stream, 60);
        $login = 'user ' . ($source['callsign'] ?? 'pc7x') . ' ' . ($source['passcode'] ?? '-1') .
            ' pc7x.repeaters 1.0' . (($source['filter'] ?? '') !== '' ? ' filter ' . $source['filter'] : '');
        fwrite($stream, $login . "\r\n");

        return $stream;
    }

    private function processLine(string $line): void
    {
        $nowMs = (float) round(microtime(true) * 1000.0);
        if (!isset($this->state['tracker'])) $this->state['tracker'] = $this->tracker->emptyState();

        $changed = false;
        $events = $this->tracker->processLine($line, $this->state['tracker'], $nowMs, $changed);
        if (!$changed && count($events) === 0) return;

        $nextId = (int) ($this->state['nextEventId'] ?? 1);
        $this->state['snapshot'] = $this->tracker->buildSnapshot($this->state['tracker'], $nowMs);
        $this->state['updatedAt'] = gmdate('c');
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
        $this->dirty = true;
    }

    private function updateSources(array $sources, array $streams): void
    {
        $entries = [];
        foreach ($sources as $index => $source) {
            $entries[] = [
                'source' => 'source-' . $index,
                'host' => $source['host'] ?? '',
                'port' => (int) ($source['port'] ?? 0),
                'filter' => $source['filter'] ?? '',
                'connected' => isset($streams['source-' . $index]),
            ];
        }

        $this->state['sources'] = $entries;
        $this->dirty = true;
    }

    private function flushIfDue(): void
    {
        if (!$this->dirty) return;
        if (microtime(true) - $this->lastFlushAt < 0.2) return;
        $this->flush();
    }

    private function flush(): void
    {
        if (!$this->dirty) return;
        $this->lastFlushAt = microtime(true);

        try {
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
            fwrite(STDERR, "APRS state save failed: " . $error->getMessage() . "\n");
        }
    }
}
